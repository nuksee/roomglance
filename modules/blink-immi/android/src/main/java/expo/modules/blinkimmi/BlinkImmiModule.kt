package expo.modules.blinkimmi

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaRecorder
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.Certificate
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SNIHostName
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * SHA-256 of the public key in the self-signed certificate of Blink's classic
 * relays (CN=*.immedia-semi.com, valid 2017 to 2039), as seen on 2026-12-23.
 * Same value in desktop/src/main/immi.ts.
 */
private const val BLINK_RELAY_KEY_SHA256 = "661394beadc70ca404e45a3a74a26a3adedd557869e9d10467e154b9ecd5c456"

class ImmiStartOptions : Record {
  @Field var host: String = ""
  @Field var port: Int = 443
  @Field var serial: String = ""
  @Field var clientId: Int = 0
  @Field var liveviewToken: String = ""
  @Field var connId: String = ""
  @Field var blinkCert: Boolean = false
}

/**
 * Blink IMMI live-view relay client.
 *
 * Protocol (from blinkpy's API.md / livestream.py, cross-checked against the
 * official app): TLS to the relay host/port Blink returns, then a 122-byte
 * auth header, then framed packets: 9-byte header (msgtype 1 + sequence 4 +
 * length 4, big-endian) + payload. Type 0x00 payloads starting with 0x47 are
 * MPEG-TS (H.264 + AAC). Send keepalive 0x0A ~every 10 s and latency-stats
 * 0x12 every 1 s or the relay drops the consumer (~15 s).
 *
 * The TS payloads are re-served over a loopback HTTP server so expo-video
 * (ExoPlayer) can play the progressive stream.
 *
 * Several streams can run at once (one per camera, for the multi-camera
 * grid). Each is keyed by a JS-chosen stream id, and every event carries it.
 */
class BlinkImmiModule : Module() {
  private val executor = Executors.newCachedThreadPool()
  private val streams = ConcurrentHashMap<String, ImmiStream>()

  override fun definition() = ModuleDefinition {
    Name("BlinkImmi")
    Events("onImmiEvent")

    AsyncFunction("start") { id: String, options: ImmiStartOptions ->
      streams.remove(id)?.stop()
      val stream = ImmiStream(id, options)
      streams[id] = stream
      mapOf("localUrl" to stream.start())
    }

    AsyncFunction("stop") { id: String ->
      streams.remove(id)?.stop()
    }

    AsyncFunction("stopAll") {
      stopAll()
    }

    AsyncFunction("requestMicPermission") { promise: Promise ->
      // Already granted: answer here. Asking again opens Android's (invisible)
      // permission screen, which pauses the app and with it every player,
      // and the mic records silence while the app isn't in front.
      val ctx = appContext.reactContext
      if (ctx != null && ctx.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
        promise.resolve(mapOf("granted" to true, "status" to "granted", "canAskAgain" to true, "expires" to "never"))
      } else {
        Permissions.askForPermissionsWithPermissionsManager(
          appContext.permissions,
          promise,
          Manifest.permission.RECORD_AUDIO,
        )
      }
    }

    // Push to talk: phone mic -> camera speaker over the open live session.
    AsyncFunction("startTalk") { id: String ->
      val stream = streams[id] ?: throw IllegalStateException("Live view is not open")
      val context = appContext.reactContext ?: throw IllegalStateException("No app context")
      if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        throw IllegalStateException("Microphone permission is off")
      }
      stream.startTalk()
    }

    AsyncFunction("stopTalk") { id: String ->
      streams[id]?.stopTalk()
    }

    OnDestroy { stopAll() }
  }

  private fun stopAll() {
    for (id in streams.keys.toList()) streams.remove(id)?.stop()
  }

  private inner class ImmiStream(private val id: String, private val options: ImmiStartOptions) {
    private var scheduler: ScheduledExecutorService? = null
    private var relaySocket: Socket? = null
    private var httpServer: ServerSocket? = null
    private val httpClients = CopyOnWriteArrayList<OutputStream>()
    private val running = AtomicBoolean(false)
    private var firstVideoSent = false
    @Volatile private var relayOut: OutputStream? = null
    @Volatile private var talkAck: CountDownLatch? = null
    private val talking = AtomicBoolean(false)
    private var talkThread: Thread? = null
    private var audioSeq = 0
    @Volatile private var micPeak = 0
    @Volatile private var micSilenced = false
    // Camera stream bytes received while talking (does video keep coming?).
    @Volatile private var talkTsBytes = 0L

    private fun emit(type: String, extra: Map<String, Any?> = emptyMap()) {
      sendEvent("onImmiEvent", mapOf("type" to type, "id" to id) + extra)
    }

    fun start(): String {
      running.set(true)

      // Loopback HTTP server first so JS gets a URL immediately; the player
      // connects and waits for TS bytes once the relay starts sending.
      val server = ServerSocket(0, 4, java.net.InetAddress.getByName("127.0.0.1"))
      httpServer = server
      val localUrl = "http://127.0.0.1:${server.localPort}/live.ts"
      executor.execute { acceptHttpClients(server) }

      executor.execute {
        try {
          runRelay()
        } catch (e: Exception) {
          if (running.get()) emit("error", mapOf("message" to (e.message ?: e.javaClass.simpleName)))
        } finally {
          // Relay gone: release the socket/keepalives and end the player's
          // HTTP stream so it doesn't hang waiting for bytes.
          synchronized(this) {
            if (running.get()) {
              emit("closed", mapOf("reason" to "relay ended"))
              stop()
              streams.remove(id, this@ImmiStream)
            }
          }
        }
      }
      emit("connected", mapOf("localUrl" to localUrl))
      return localUrl
    }

    private fun runRelay() {
      val socket = connectTls(options)
      synchronized(this) {
        if (!running.get()) {
          runCatching { socket.close() }
          return
        }
        relaySocket = socket
      }
      val out = socket.getOutputStream()
      val input = DataInputStream(BufferedInputStream(socket.getInputStream()))

      out.write(buildAuthHeader(options))
      // The official app sends a sequence-0 keepalive right after the auth
      // header (needed for talk, per the blink-plus Home Assistant project).
      out.write(packetHeader(0x0A, 0, sequence = 0))
      out.flush()
      relayOut = out

      // Liveness: relays drop silent consumers after ~15 s. Same packets and
      // cadence as blinkpy livestream.send(): keepalive 0x0A with an
      // incrementing sequence every 10 s, latency-stats 0x12 (sequence 1000,
      // 24 zero bytes of stats) every 1 s.
      val sched = Executors.newScheduledThreadPool(1)
      synchronized(this) {
        if (!running.get()) {
          sched.shutdownNow()
          return
        }
        scheduler = sched
      }
      var keepaliveSeq = 0
      val latencyStats = packetHeader(0x12, 24, sequence = 1000) + ByteArray(24)
      sched.scheduleAtFixedRate({
        runCatching {
          keepaliveSeq += 1
          synchronized(out) { out.write(packetHeader(0x0A, 0, sequence = keepaliveSeq)); out.flush() }
        }
      }, 0, 10, TimeUnit.SECONDS)
      sched.scheduleAtFixedRate({
        runCatching { synchronized(out) { out.write(latencyStats); out.flush() } }
      }, 0, 1, TimeUnit.SECONDS)

      val header = ByteArray(9)
      while (running.get()) {
        input.readFully(header)
        val msgType = header[0].toInt() and 0xFF
        val length = ByteBuffer.wrap(header, 5, 4).int
        if (length < 0 || length > 4_000_000) throw IllegalStateException("bad IMMI frame length $length")
        val payload = ByteArray(length)
        if (length > 0) input.readFully(payload)

        // 0x00 = media; MPEG-TS payloads start with sync byte 0x47.
        // 0x08 = session rejection (seen on new rms relays, blinkpy #1375).
        if (msgType == 0x08) throw IllegalStateException("relay rejected the session (0x08)")
        // 0x18 = the camera accepted a talk (speaker) request.
        if (msgType == 0x18) talkAck?.countDown()
        if (msgType == 0x00 && payload.isNotEmpty() && payload[0] == 0x47.toByte()) {
          if (!firstVideoSent) {
            firstVideoSent = true
            emit("firstVideo")
          }
          if (talking.get()) talkTsBytes += payload.size
          broadcast(payload)
        }
      }
    }

    private fun acceptHttpClients(server: ServerSocket) {
      while (running.get() && !server.isClosed) {
        val client = runCatching { server.accept() }.getOrNull() ?: break
        executor.execute {
          runCatching {
            val reader = client.getInputStream().bufferedReader()
            reader.readLine() // request line; headers ignored
            while (true) {
              val line = reader.readLine() ?: break
              if (line.isEmpty()) break
            }
            val out = client.getOutputStream()
            out.write(
              ("HTTP/1.1 200 OK\r\n" +
                "Content-Type: video/mp2t\r\n" +
                "Cache-Control: no-store\r\n" +
                "Connection: close\r\n\r\n").toByteArray()
            )
            out.flush()
            httpClients.add(out)
            if (!running.get()) runCatching { client.close() }
          }
        }
      }
    }

    private fun broadcast(payload: ByteArray) {
      for (client in httpClients) {
        runCatching {
          synchronized(client) { client.write(payload); client.flush() }
        }.onFailure { httpClients.remove(client) }
      }
    }

    private fun writePacket(msgType: Int, sequence: Int, payload: ByteArray = ByteArray(0)) {
      val out = relayOut ?: throw IllegalStateException("Live view is not connected yet")
      synchronized(out) {
        out.write(packetHeader(msgType, payload.size, sequence = sequence))
        if (payload.isNotEmpty()) out.write(payload)
        out.flush()
      }
    }

    /**
     * Talk sequence (unofficial; from github.com/zperkd/blink-plus, verified
     * there on a Blink Mini): 0x17 with control id 3 opens the speaker, wait
     * for a 0x18 reply, then one ADTS AAC-LC 16 kHz mono frame per 0x05
     * packet with a sequence counting from 0; 0x17 with id 4 closes it.
     */
    fun startTalk() {
      if (talking.get()) return
      val latch = CountDownLatch(1)
      talkAck = latch
      writePacket(0x17, 3)
      if (!latch.await(3, TimeUnit.SECONDS)) {
        talkAck = null
        throw IllegalStateException("The camera did not accept talk")
      }
      talkAck = null
      audioSeq = 0
      micPeak = 0
      micSilenced = false
      talkTsBytes = 0L
      talking.set(true)
      emit("talkStarted")
      talkThread = Thread({ runTalk() }, "immi-talk-$id").also { it.start() }
    }

    fun stopTalk() {
      if (!talking.getAndSet(false)) return
      talkThread?.join(1500)
      talkThread = null
      runCatching { writePacket(0x17, 4) }
      // Diagnostics for the UI: frames sent (64 ms each) and loudest mic sample.
      emit("talkStopped", mapOf("frames" to audioSeq, "micPeak" to micPeak, "micSilenced" to micSilenced, "videoKb" to (talkTsBytes / 1024).toInt()))
    }

    @SuppressLint("MissingPermission") // checked in startTalk
    private fun runTalk() {
      val rate = 16000
      var recorder: AudioRecord? = null
      var codec: MediaCodec? = null
      try {
        val minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        recorder = AudioRecord(
          // Voice-call source: echo cancellation, so the camera's own sound
          // from the phone speaker isn't sent back to it.
          MediaRecorder.AudioSource.VOICE_COMMUNICATION,
          rate,
          AudioFormat.CHANNEL_IN_MONO,
          AudioFormat.ENCODING_PCM_16BIT,
          maxOf(minBuf, 8192),
        )
        val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1).apply {
          setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
          setInteger(MediaFormat.KEY_BIT_RATE, 24000)
          setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 8192)
        }
        codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC).apply {
          configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
          start()
        }
        if (recorder.state != AudioRecord.STATE_INITIALIZED) throw IllegalStateException("The phone mic could not be opened")
        recorder.startRecording()
        var checkedSilence = false
        val pcm = ByteArray(2048)
        val info = MediaCodec.BufferInfo()
        var ptsUs = 0L
        while (talking.get() && running.get()) {
          val n = recorder.read(pcm, 0, pcm.size)
          if (n <= 0) continue
          if (!checkedSilence && android.os.Build.VERSION.SDK_INT >= 29) {
            checkedSilence = true
            // Android hands silence to an app it doesn't let record (mic
            // privacy switch, app not in front, another app holding the mic).
            micSilenced = recorder.activeRecordingConfiguration?.isClientSilenced == true
          }
          var i = 0
          while (i + 1 < n) {
            val v = kotlin.math.abs(((pcm[i + 1].toInt() shl 8) or (pcm[i].toInt() and 0xFF)).toShort().toInt())
            if (v > micPeak) micPeak = v
            i += 2
          }
          val inIndex = codec.dequeueInputBuffer(10_000)
          if (inIndex >= 0) {
            val buffer = codec.getInputBuffer(inIndex)!!
            buffer.clear()
            val len = minOf(n, buffer.remaining())
            buffer.put(pcm, 0, len)
            codec.queueInputBuffer(inIndex, 0, len, ptsUs, 0)
            ptsUs += (len / 2) * 1_000_000L / rate
          }
          var outIndex = codec.dequeueOutputBuffer(info, 0)
          while (outIndex >= 0) {
            if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0 && info.size > 0) {
              val buffer = codec.getOutputBuffer(outIndex)!!
              val aac = ByteArray(info.size)
              buffer.position(info.offset)
              buffer.get(aac)
              writePacket(0x05, audioSeq, adts(aac))
              audioSeq += 1
            }
            codec.releaseOutputBuffer(outIndex, false)
            outIndex = codec.dequeueOutputBuffer(info, 0)
          }
        }
      } catch (e: Exception) {
        if (running.get()) emit("talkError", mapOf("message" to (e.message ?: e.javaClass.simpleName)))
        talking.set(false)
      } finally {
        runCatching { recorder?.stop() }
        runCatching { recorder?.release() }
        runCatching { codec?.stop() }
        runCatching { codec?.release() }
      }
    }

    /** 7-byte ADTS header: AAC-LC, 16 kHz (index 8), mono, no CRC. */
    private fun adts(aac: ByteArray): ByteArray {
      val length = aac.size + 7
      val header = byteArrayOf(
        0xFF.toByte(),
        0xF1.toByte(),
        0x60.toByte(),
        (0x40 or (length shr 11)).toByte(),
        ((length shr 3) and 0xFF).toByte(),
        (((length and 7) shl 5) or 0x1F).toByte(),
        0xFC.toByte(),
      )
      return header + aac
    }

    @Synchronized
    fun stop() {
      talking.set(false)
      running.set(false)
      relayOut = null
      scheduler?.shutdownNow(); scheduler = null
      runCatching { relaySocket?.close() }; relaySocket = null
      runCatching { httpServer?.close() }; httpServer = null
      // Closing the player's stream ends playback instead of leaving it waiting.
      for (client in httpClients) runCatching { client.close() }
      httpClients.clear()
    }
  }

  /**
   * TLS to the relay, always verified: either an ordinary certificate valid
   * for the host or, on classic relays (`blinkCert`), the one self-signed
   * certificate Blink uses for them. Nothing is sent before that check.
   */
  private fun connectTls(options: ImmiStartOptions): Socket {
    val system = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
      .apply { init(null as KeyStore?) }
      .trustManagers.filterIsInstance<X509TrustManager>().first()
    fun isBlinkCert(cert: Certificate) = options.blinkCert && sha256Hex(cert.publicKey.encoded) == BLINK_RELAY_KEY_SHA256
    val trust = object : X509TrustManager {
      override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) =
        system.checkClientTrusted(chain, authType)
      override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
        if (!isBlinkCert(chain[0])) system.checkServerTrusted(chain, authType)
      }
      override fun getAcceptedIssuers(): Array<X509Certificate> = system.acceptedIssuers
    }
    val factory = SSLContext.getInstance("TLS").apply { init(null, arrayOf<TrustManager>(trust), null) }.socketFactory
    val socket = factory.createSocket() as SSLSocket
    try {
      socket.connect(InetSocketAddress(options.host, options.port), 15_000)
      socket.soTimeout = 30_000
      if (options.host.any { it.isLetter() } && ':' !in options.host) {
        // An unconnected SSLSocket may skip SNI, so ask for it.
        socket.sslParameters = socket.sslParameters.apply { serverNames = listOf(SNIHostName(options.host)) }
      }
      try {
        socket.startHandshake()
      } catch (e: SSLHandshakeException) {
        if (generateSequence<Throwable>(e) { it.cause }.any { it is CertificateException }) throw unverified()
        throw e
      }
      // The handshake checks who issued a certificate, not the name on it.
      if (!isBlinkCert(socket.session.peerCertificates[0]) &&
        !HttpsURLConnection.getDefaultHostnameVerifier().verify(options.host, socket.session)
      ) throw unverified()
      return socket
    } catch (e: Exception) {
      runCatching { socket.close() }
      throw e
    }
  }

  private fun unverified() = IllegalStateException("could not confirm that this is Blink's video server")

  private fun sha256Hex(bytes: ByteArray) =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

  /** 122-byte IMMI auth header; layout per blinkpy API.md. */
  private fun buildAuthHeader(options: ImmiStartOptions): ByteArray {
    val buf = ByteArrayOutputStream(122)
    fun u32(v: Int) = buf.write(ByteBuffer.allocate(4).putInt(v).array())
    fun padded(value: String, size: Int) {
      val bytes = value.toByteArray(Charsets.UTF_8)
      u32(size)
      buf.write(bytes, 0, minOf(bytes.size, size))
      repeat(size - minOf(bytes.size, size)) { buf.write(0) }
    }
    u32(0x28) // magic 00 00 00 28
    padded(options.serial, 16) // sent as-is, like blinkpy
    u32(options.clientId)
    buf.write(0x01); buf.write(0x08) // static
    padded(options.liveviewToken, 64)
    padded(options.connId, 16)
    u32(1) // trailer 00 00 00 01
    val header = buf.toByteArray()
    check(header.size == 122) { "auth header must be 122 bytes, got ${header.size}" }
    return header
  }

  private fun packetHeader(msgType: Int, payloadLength: Int, sequence: Int = 0): ByteArray {
    val buf = ByteBuffer.allocate(9)
    buf.put(msgType.toByte())
    buf.putInt(sequence)
    buf.putInt(payloadLength)
    return buf.array()
  }
}

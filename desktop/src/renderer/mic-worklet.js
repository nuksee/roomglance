/** Hands the microphone's samples to the page in blocks of one AAC frame. */
class MicBlocks extends AudioWorkletProcessor {
  block = new Float32Array(1024);
  filled = 0;

  process([input]) {
    const samples = input[0];
    if (!samples) return true;
    for (const sample of samples) {
      this.block[this.filled++] = sample;
      if (this.filled === this.block.length) {
        this.port.postMessage(this.block);
        this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic-blocks', MicBlocks);

// بوابة المقاطعة — قاعدة محمد (2026-12-30): كلام الصديق لا يُقطع إلا بكلام الطفل المستمر أكثر من 1.5 ثانية.
// - أثناء شرح الصديق: صوت الطفل لا يُرسل إلى Gemini؛ يُحفظ في الذاكرة.
// - إذا استمر الكلام 1.5 ثانية (15 مقطعًا × 100ms، مع سماح 300ms انقطاع داخل الكلام)
//   تُعدّ مقاطعة: يُرسل كل ما حُفظ من بداية الكلام فورًا ثم يكمل البث، ويُوقف صوت الصديق.
// - الضجيج القصير (باب، ضحكة، كلمة عابرة) يُهمل ولا يُرسل، فيكمل الصديق شرحه بلا انقطاع.
// - مقاومة الصدى: أثناء التشغيل لا يُحسب الصوت كلامًا للطفل إلا إذا كان أعلى من صدى الصديق بوضوح.

export const CHUNK_MS = 100;
export const BARGE_IN_MS = 1500;
export const BARGE_IN_CHUNKS = BARGE_IN_MS / CHUNK_MS;
export const MAX_GAP_CHUNKS = 3;
export const ECHO_RATIO = 2.5;
export const MAX_HELD_CHUNKS = 30;

export class BargeInGate {
  constructor({ loudRms = 1100, triggerChunks = BARGE_IN_CHUNKS, maxGapChunks = MAX_GAP_CHUNKS, echoRatio = ECHO_RATIO, maxHeldChunks = MAX_HELD_CHUNKS } = {}) {
    Object.assign(this, { loudRms, triggerChunks, maxGapChunks, echoRatio, maxHeldChunks });
    this.reset();
  }

  reset() { this.held = []; this.speechChunks = 0; this.gap = 0; this.echoFloor = 0; }

  /** هل يجري الآن عدّ كلام الطفل أثناء شرح الصديق؟ (لعرض «سمعتك…» في الواجهة) */
  get isSpeaking() { return this.speechChunks > 0; }

  threshold(playing) { return playing ? Math.max(this.loudRms, this.echoFloor * this.echoRatio) : this.loudRms; }

  /** أرضية الصدى: تتعلم من الصوت الهادئ أثناء التشغيل فقط، وأصوات الطفل لا ترفعها */
  trackEcho(rms, playing, loud) {
    if (!playing) { this.echoFloor = 0; return; }
    if (loud) return;
    this.echoFloor = Math.min(this.loudRms, this.echoFloor * 0.9 + rms * 0.1);
  }

  /**
   * @param {Int16Array} chunk مقطع 100ms
   * @param {number} rms مستواه
   * @param {boolean} speaking الصديق في دور كلام الآن
   * @param {boolean} playing صوت الصديق يُشغَّل فعلًا (للصدى)
   * @returns {{toSend: Int16Array[], interrupt: boolean}}
   */
  onChunk(chunk, rms, speaking = false, playing = false) {
    // أول مقطع أثناء التشغيل: لا نعرف الصدى بعد، فلا نرفع الحد فوق مستوى الصوت الحالي
    if (playing && this.echoFloor === 0) this.echoFloor = Math.max(1, Math.min(rms, this.loudRms));
    const loud = rms > this.threshold(playing);
    this.trackEcho(rms, playing, loud);

    // الصديق ساكت: الصوت يمر فورًا، وأي شيء محفوظ يُرسل قبله
    if (!speaking) {
      const out = this.held.length ? [...this.held, chunk] : [chunk];
      this.reset();
      return { toSend: out, interrupt: false };
    }

    if (this.held.length < this.maxHeldChunks) this.held.push(chunk);
    if (loud) { this.speechChunks++; this.gap = 0; }
    else if (this.speechChunks > 0 && ++this.gap > this.maxGapChunks) {
      // انقطاع أطول من 300ms: ما سبق لم يكن كلامًا متواصلًا
      this.speechChunks = 0; this.gap = 0; this.held = [];
    }

    if (this.speechChunks >= this.triggerChunks) {
      const out = this.held;
      this.reset();
      return { toSend: out, interrupt: true };
    }
    return { toSend: [], interrupt: false };
  }
}

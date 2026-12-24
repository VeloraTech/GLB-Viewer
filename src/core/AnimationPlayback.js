/**
 * Controls one glTF animation clip at a time through a Three.js AnimationMixer.
 */
export class AnimationPlayback {
  constructor({ mixer, clips = [], loopRepeat = 2201, loopOnce = 2200 } = {}) {
    if (!mixer || typeof mixer.clipAction !== 'function' || !Array.isArray(clips)) throw new TypeError('An AnimationMixer and animation clip array are required.');
    this.mixer = mixer; this.clips = clips; this.loopRepeat = loopRepeat; this.loopOnce = loopOnce;
    this.selectedIndex = -1; this.action = null; this.loop = 'repeat'; this.speed = 1; this.isPlaying = false;
    this._onFinished = event => {
      if (event.action !== this.action || this.loop !== 'once') return;
      this.isPlaying = false; this.action.paused = true;
    };
    this.mixer.addEventListener?.('finished', this._onFinished);
    if (clips.length) this.select(0);
  }
  get duration() { return Math.max(0, Number(this.clips[this.selectedIndex]?.duration) || 0); }
  get time() {
    if (!this.action || !this.duration) return 0;
    const time = Math.max(0, Number(this.action.time) || 0);
    // Seeking to exactly the end must report the end, not wrap to the start.
    return this.loop === 'repeat' && time > this.duration ? time % this.duration : Math.min(time, this.duration);
  }
  select(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.clips.length) throw new RangeError('The selected animation clip does not exist.');
    this.mixer.stopAllAction(); this.selectedIndex = index; this.action = this.mixer.clipAction(this.clips[index]);
    this.action.reset(); this.action.enabled = true; this.action.clampWhenFinished = true;
    this._applyLoop(); this.action.setEffectiveTimeScale(this.speed); this.action.play(); this.action.paused = true;
    this.isPlaying = false; this.mixer.update?.(0); return this.clips[index];
  }
  _applyLoop() {
    if (this.action) this.action.setLoop(this.loop === 'once' ? this.loopOnce : this.loopRepeat, this.loop === 'once' ? 1 : Infinity);
  }
  play() {
    if (!this.action) return false;
    if (this.duration && this.time >= this.duration && this.loop === 'once') this.seek(0);
    this.action.enabled = true; this.action.paused = false; this.action.play(); this.isPlaying = true; return true;
  }
  pause() { if (!this.action) return false; this.action.paused = true; this.isPlaying = false; return true; }
  stop() {
    if (!this.action) return false;
    this.action.stop(); this.action.reset(); this.action.play(); this.action.paused = true; this.isPlaying = false; this.mixer.update?.(0); return true;
  }
  seek(seconds) {
    if (!this.action) return 0;
    const next = Math.min(this.duration, Math.max(0, Number(seconds) || 0));
    this.action.paused = true; this.action.time = next; this.isPlaying = false; this.mixer.update?.(0); return next;
  }
  setLoop(mode) {
    if (mode !== 'repeat' && mode !== 'once') throw new TypeError('Loop mode must be repeat or once.');
    this.loop = mode; this._applyLoop(); return this.loop;
  }
  setSpeed(value) {
    const next = Math.min(2, Math.max(0.1, Number(value) || 1));
    this.speed = next; this.action?.setEffectiveTimeScale(next); return next;
  }
  dispose() {
    this.pause(); this.mixer.removeEventListener?.('finished', this._onFinished);
    this.mixer.stopAllAction(); this.action = null; this.isPlaying = false;
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationPlayback } from '../src/core/AnimationPlayback.js';
function makeMixer() {
  const actions = new Map(), listeners = new Map();
  return {
    actions, updates: 0,
    clipAction(clip) {
      if (!actions.has(clip)) actions.set(clip, {
        time:0,paused:false,enabled:false,clampWhenFinished:false,loop:null,repetitions:0,speed:1,playing:false,
        reset(){this.time=0;return this;},play(){this.playing=true;return this;},stop(){this.playing=false;this.time=0;return this;},
        setLoop(loop,repetitions){this.loop=loop;this.repetitions=repetitions;return this;},setEffectiveTimeScale(value){this.speed=value;return this;}
      });
      return actions.get(clip);
    },
    stopAllAction(){for(const action of actions.values())action.stop();},update(){this.updates++;},
    addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type){listeners.delete(type);},
    finish(action){listeners.get('finished')?.({action});}
  };
}
const clips=[{name:'Idle',duration:4},{name:'Walk',duration:2.5}];
test('selects one clip and leaves it paused until explicit playback',()=>{
  const mixer=makeMixer(),playback=new AnimationPlayback({mixer,clips});
  assert.equal(playback.selectedIndex,0);assert.equal(playback.isPlaying,false);assert.equal(mixer.actions.size,1);assert.equal(playback.action.paused,true);
  playback.select(1);assert.equal(mixer.actions.get(clips[0]).playing,false);assert.equal(playback.action.loop,2201);assert.equal(playback.duration,2.5);
});
test('supports play, pause, stop and timeline scrubbing',()=>{
  const mixer=makeMixer(),playback=new AnimationPlayback({mixer,clips});
  assert.equal(playback.play(),true);assert.equal(playback.isPlaying,true);playback.seek(2.25);
  assert.equal(playback.time,2.25);assert.equal(playback.isPlaying,false);assert.equal(playback.action.paused,true);
  playback.play();playback.pause();assert.equal(playback.isPlaying,false);playback.stop();assert.equal(playback.time,0);
});
test('supports once/repeat loop modes and bounded playback speed',()=>{
  const mixer=makeMixer(),playback=new AnimationPlayback({mixer,clips});
  playback.setLoop('once');assert.equal(playback.action.loop,2200);assert.equal(playback.action.repetitions,1);
  playback.setSpeed(9);assert.equal(playback.speed,2);assert.equal(playback.action.speed,2);
  playback.setLoop('repeat');assert.equal(playback.action.loop,2201);assert.equal(playback.action.repetitions,Infinity);
  assert.throws(()=>playback.setLoop('pingpong'),/Loop mode/);
});
test('clamps timeline and restarts a completed once clip from the beginning',()=>{
  const mixer=makeMixer(),playback=new AnimationPlayback({mixer,clips});playback.setLoop('once');playback.seek(99);
  assert.equal(playback.time,4);playback.play();assert.equal(playback.time,0);assert.equal(playback.isPlaying,true);
});
test('finished once clip transitions to paused state and dispose releases mixer actions',()=>{
  const mixer=makeMixer(),playback=new AnimationPlayback({mixer,clips});playback.setLoop('once');playback.play();
  mixer.finish(playback.action);assert.equal(playback.isPlaying,false);playback.dispose();assert.equal(playback.action,null);
});
test('seeking to the exact end of a repeating clip reports the end, so an opened lid stays open',()=>{
  const playback=new AnimationPlayback({mixer:makeMixer(),clips});playback.seek(4);
  assert.equal(playback.time,4);
});

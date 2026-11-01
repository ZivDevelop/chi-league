import assert from 'node:assert/strict';
import { Bot } from '../src/ai/bot';
import { DIFFICULTIES, TIERS } from '../src/ai/tiers';
import { createWorld } from '../src/sim/world';
import { createRng } from '../src/sim/rng';
import { abilityOf } from '../src/data/elements';
import { BUTTON } from '../src/input/command';
for(const difficulty of DIFFICULTIES) {
  const w=createWorld({elements:['fire','fire'],seed:7});w.round.phase='fight';
  const me=w.fighters[1],foe=w.fighters[0];me.yaw=0.42;me.state='cast';me.activeAbility=abilityOf(me,'ultimate').id;
  const bot=new Bot(1,difficulty),rng=createRng(18);
  for(let tick=0;tick<120;tick++) {
    w.tick=tick;foe.pos.x=Math.sin(tick)*9;foe.pos.z=-5;
    const cmd=bot.think(w,rng);assert.equal(cmd.aimYaw,0.42,difficulty+' must not track during ultimate cast');
  }
  me.state='channel';
  for(let tick=120;tick<140;tick++){w.tick=tick;foe.pos.x+=2;assert.equal(bot.think(w,rng).aimYaw,0.42,difficulty+' channel must retain commitment')}
  if(TIERS[difficulty].attackPauseTicks>0){
    me.state='recovery';bot.think(w,rng);me.state='idle';me.activeAbility=null;me.ult=0;
    const attackMask=BUTTON.primary|BUTTON.secondary|BUTTON.utility|BUTTON.ultimate;
    for(let tick=140;tick<139+TIERS[difficulty].attackPauseTicks;tick++){
      w.tick=tick;assert.equal(bot.think(w,rng).buttons&attackMask,0,difficulty+' must leave its promised opening');
    }
  }
}
assert.equal(DIFFICULTIES.length,7);
for(let i=0;i<4;i++){
 const a=TIERS[DIFFICULTIES[i]],b=TIERS[DIFFICULTIES[i+1]];
 assert(a.reactionTicks>b.reactionTicks && a.aimError>b.aimError && a.attackPauseTicks>b.attackPauseTicks);
}
console.log('PASS: seven tiers; four ordered easier tiers; ultimate aim commitment; easy-tier attack openings.');

const assert = require('node:assert/strict');
const { test } = require('node:test');
const W = require('./app-modules.cjs').loadModule('watchability-module');
const base = { completed: true, combinedScore: 28, finalMargin: 9, overtime: false,
 erasedDeficitSecondHalf: 0, erasedDeficitFourthQuarter: 0, leadChanges: 0,
 q4TyingOrGoAhead: false, q4ScoreClockUpperBound: null, latePossessionChance: false,
 minQ4Margin: 20, endQ3Margin: 20, homeRecordDifferential: 0, awayRecordDifferential: 0 };
const category = (id, m) => W.evaluate({...base,...m}).rules.find(r=>r.id===id);
test('nine capped categories implement score, margin, OT, comeback and record boundaries',()=>{
 assert.equal(W.evaluate(base).rules.length,9);
 for(const n of [28,29]) assert.equal(category('general-scoring',{combinedScore:n}).points,n>28?1:0);
 for(const n of [0,2,3,8,9]) assert.equal(category('close-finish',{finalMargin:n}).points,n<=2?2:n<=8?1:0);
 assert.equal(category('overtime',{overtime:true,finalMargin:0}).points,1);
 assert.equal(category('comeback',{erasedDeficitSecondHalf:15,erasedDeficitFourthQuarter:8}).points,2);
 assert.equal(category('comeback',{erasedDeficitSecondHalf:0,erasedDeficitFourthQuarter:8}).points,2);
 assert.equal(W.evaluate({...base,homeRecordDifferential:7,awayRecordDifferential:7}).points,2);
});
test('partial lead evidence awards supported minimum and retains unresolved upper tier',()=>{
 for(const n of [0,2,3,4,5,7,10]) assert.equal(category('lead-changes',{leadChanges:n}).points,n>=5?2:n>=3?1:0);
 const r=category('lead-changes',{leadChanges:null,leadChangesLowerBound:3});
 assert.equal(r.points,1); assert.equal(r.tiers[1].matched,null);
 assert.equal(category('lead-changes',{leadChanges:null,leadChangesLowerBound:5}).points,2);
});
test('drama alternatives and shootout tiers preserve known evidence',()=>{
 for(const seconds of [301,300,299]) assert.equal(category('late-drama',{q4TyingOrGoAhead:true,q4ScoreClockUpperBound:seconds}).points,seconds<=300?2:1);
 assert.equal(category('late-drama',{q4TyingOrGoAhead:null,possessionEvidence:[{period:4,deficit:7,endClock:180,endInclusive:true}]}).points,1);
 for(const total of [54,55,64,65]) assert.equal(category('shootout',{combinedScore:total,finalMargin:10}).points,total>=65?2:total>=55?1:0);
 assert.equal(category('shootout',{combinedScore:65,finalMargin:30,minQ4Margin:7}).points,2);
 assert.equal(category('shootout',{combinedScore:55,finalMargin:30,minQ4Margin:7}).points,1);
 assert.equal(category('shootout',{combinedScore:65,finalMargin:30,endQ3Margin:10}).points,2);
});
test('pure-threshold stars, six-point recommendation cutoff, and independent immutable ranking',()=>{
 const five = W.evaluate({...base,combinedScore:63,finalMargin:1,homeRecordDifferential:2,awayRecordDifferential:2});
 assert.equal(five.points,5); assert.equal(five.watchable,false); assert.equal(five.recommendation.threshold,6);
 const six = W.evaluate({...base,combinedScore:65,finalMargin:1,homeRecordDifferential:2,awayRecordDifferential:2});
 assert.equal(six.points,6); assert.equal(six.watchable,true);
 for(const [scores,stars] of [[[10,8,7,6,5],[1,1,0,0,0]],[[8,8,7],[1,1,0]],[[7,7,6],[0,0,0]],[[6],[0]],[[5,4],[0,0]]]){
 const items=scores.map(points=>({metrics:{completed:true},evaluation:{points,watchable:points>=6}}));
 const ranked=W.rankWeek(items);
 assert.deepEqual(ranked.map(x=>x.ranking.stars),stars); assert.ok(items.every(x=>!x.ranking));
 }
 const explanations=W.rankWeek([8,6,5].map(points=>({metrics:{completed:true},evaluation:{points,watchable:points>=6}}))).map(x=>x.ranking.explanation);
 assert.deepEqual(explanations,['At least 8 points; 1 star','Recommended with 6–7 points; no stars','Not recommended; no stars']);
 const lowScoring = W.evaluate({...base,combinedScore:28,finalMargin:1,overtime:true,q4TyingOrGoAhead:true,q4ScoreClockUpperBound:120,homeRecordDifferential:2,awayRecordDifferential:2});
 assert.equal(lowScoring.points,6); assert.equal(lowScoring.watchable,true);
 const edgeRanked = W.rankWeek([
  {id:'done',metrics:{completed:true},evaluation:{points:6,watchable:true}},
  {id:'nonwatchable',metrics:{completed:true},evaluation:{points:9,watchable:false}},
  {id:'live',metrics:{completed:false},evaluation:{points:10,watchable:true}}
 ]);
 const nonWatchable = edgeRanked.find(x=>x.id==='nonwatchable').ranking;
 assert.equal(nonWatchable.stars,0); assert.equal(nonWatchable.explanation,'Not recommended; no stars');
 const live = edgeRanked.find(x=>x.id==='live').ranking;
 assert.equal(live.stars,0); assert.equal(live.rank,null); assert.equal(live.tiedForFirst,false);
 assert.equal(live.explanation,'Not recommended; no stars');
});

test('a proved drama clock upper bound cannot disprove the five-minute tier', () => {
 const rule = category('late-drama', { q4TyingOrGoAhead: true, q4ScoreClockUpperBound: 310 });
 assert.equal(rule.points, 1);
 assert.equal(rule.tiers[1].matched, null);
 assert.match(rule.explanation, /higher tier unresolved/);
});

test('category totals remain capped, deterministic and restricted to completed games', () => {
 const allFacts = {...base, combinedScore: 65, finalMargin: 0, overtime: true,
  erasedDeficitSecondHalf: 15, erasedDeficitFourthQuarter: 8, q4TyingOrGoAhead: true,
  q4ScoreClockUpperBound: 300, leadChanges: 10, homeRecordDifferential: 7, awayRecordDifferential: 7};
 const result = W.evaluate(allFacts);
 assert.equal(result.points, 14);
 assert.equal(result.points, result.rules.reduce((sum, rule) => sum + rule.points, 0));
 assert.deepEqual(result, W.evaluate(allFacts));
 for (const completed of [false, null, undefined]) {
  const ineligible = W.evaluate({...allFacts, completed});
  assert.equal(ineligible.points, 0);
  assert.equal(ineligible.watchable, false);
 }
});

test('partial comeback and competitiveness bounds retain unresolved higher tiers', () => {
 const comeback = category('comeback', {erasedDeficitSecondHalf: 15, erasedDeficitFourthQuarter: 7});
 assert.equal(comeback.points, 1);
 assert.equal(comeback.tiers[1].matched, null);
 const shootout = category('shootout', {combinedScore: 65, finalMargin: 20, minQ4Margin: 11, endQ3Margin: 20});
 assert.equal(shootout.points, 0);
 assert.equal(shootout.tiers[0].matched, null);
 assert.equal(shootout.tiers[1].matched, null);
});

test('possession drama is reevaluated from compact evidence rather than a saved policy decision', () => {
 const evidence = {period:4, deficit:8, startClock:190, endClock:180, endInclusive:true};
 assert.equal(category('late-drama', {q4TyingOrGoAhead:false, latePossessionChance:false, possessionEvidence:[evidence]}).points,1);
 assert.equal(category('late-drama', {q4TyingOrGoAhead:false, latePossessionChance:true, possessionEvidence:[]}).points,0);
 for (const patch of [{deficit:9},{deficit:0},{endInclusive:false},{period:5}]) {
  assert.equal(category('late-drama', {q4TyingOrGoAhead:false, latePossessionChance:true, possessionEvidence:[{...evidence,...patch}]}).points,0);
 }
});

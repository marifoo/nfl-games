const assert = require('node:assert/strict');
const { test } = require('node:test');
const W = require('./app-modules.cjs').loadModule('watchability-module');

const header = { competitions: [{ competitors: [{ id: 'h', homeAway: 'home' }, { id: 'a', homeAway: 'away' }] }] };
const play = (id, seq, home, away, period, clock, extra = {}) => ({
    id, sequenceNumber: String(seq), homeScore: home, awayScore: away,
    period: { number: period }, clock: { displayValue: clock }, ...extra
});

test('recorded 2026 Week 12 PHI @ DAL PAT penalty preserves 21-point comeback and late drama', () => {
    const recorded = require('./fixtures/espn-401873080-pat-penalty.json');
    const game = W.normalizeGame(recorded.game);
    const playMetrics = W.extractPlayMetrics(recorded.summary, W.sourceContext(game));
    assert.equal(W.isPlayMetrics(playMetrics), true);
    assert.equal(playMetrics.erasedDeficitSecondHalf, 21);
    assert.equal(playMetrics.erasedDeficitFourthQuarter, 14);
    assert.equal(playMetrics.q4TyingOrGoAhead, true);
    assert.equal(playMetrics.q4ScoreClockUpperBound, 2);
    assert.equal(playMetrics.leadChangesLowerBound, 1);

    const metrics = W.extractMetrics(game, playMetrics, 'available');
    const evaluation = W.evaluate(metrics);
    assert.equal(evaluation.points, 9);
    assert.equal(evaluation.watchable, true);
    assert.deepEqual(evaluation.reasons, ['general-scoring', 'close-finish', 'comeback', 'late-drama', 'shootout']);

    const [ranked] = W.rankWeek([{ game, metrics, evaluation }]);
    assert.equal(ranked.ranking.stars, 1);
});

test('post-field-goal official timeout stamped with pre-FG score does not reject history or fabricate lead changes', () => {
    const summary = {
        header,
        drives: {
            previous: [
                {
                    id: 'd1',
                    plays: [
                        play('p1', 100, 14, 16, 4, '1:30', { scoringPlay: false, type: { id: '5' } }),
                        play('p2', 200, 17, 16, 4, '1:00', {
                            scoringPlay: true, scoringType: { name: 'field-goal' },
                            type: { id: '59' }, start: { down: 4, team: { id: 'h' } }
                        }),
                        play('p3', 300, 14, 16, 4, '1:00', {
                            scoringPlay: false, type: { id: '74' },
                            start: { down: -1, team: { id: 'h' } }, end: { down: -1, team: { id: 'h' } }
                        })
                    ]
                },
                {
                    id: 'd2',
                    plays: [
                        play('p4', 400, 17, 16, 4, '1:00', {
                            scoringPlay: false, type: { id: '53' },
                            start: { down: 0, team: { id: 'h' } }, end: { down: 1, team: { id: 'a' } }
                        })
                    ]
                }
            ]
        },
        scoringPlays: [{
            id: 'p2', homeScore: 17, awayScore: 16, period: { number: 4 }, clock: { displayValue: '1:00' },
            scoringType: { name: 'field-goal' }, type: { id: '59' }, team: { id: 'h' }
        }]
    };
    const facts = W.extractPlayMetrics(summary, { halftime: null, endQ3: { home: 14, away: 16 }, final: { home: 17, away: 16 } });
    assert.equal(W.isPlayMetrics(facts), true);
    assert.equal(facts.leadChangesLowerBound, 1);
    assert.equal(facts.q4TyingOrGoAhead, true);
    assert.equal(facts.q4ScoreClockUpperBound, 60);
    assert.equal(facts.dramaEvidence.source, 'scoring-play');
    assert.deepEqual(facts.dramaEvidence.before, { home: 14, away: 16 });
    assert.deepEqual(facts.dramaEvidence.after, { home: 17, away: 16 });
});

test('two-point conversion penalty and timeout on a go-ahead TD do not fabricate lead changes or deficits', () => {
    const summary = {
        header,
        drives: {
            previous: [
                {
                    id: 'd1',
                    plays: [
                        play('p1', 100, 21, 28, 4, '2:30', { scoringPlay: false, type: { id: '5' } }),
                        play('p2', 200, 29, 28, 4, '2:00', {
                            scoringPlay: true, scoringType: { name: 'touchdown' }, pointAfterAttempt: { value: 2 },
                            type: { id: '67' }, start: { down: 2, team: { id: 'h' } }
                        }),
                        play('p3', 300, 27, 28, 4, '2:00', {
                            scoringPlay: false, type: { id: '8' }, start: { down: 0, team: { id: 'h' } }, end: { down: 0 }
                        }),
                        play('p4', 400, 27, 28, 4, '2:00', {
                            scoringPlay: false, type: { id: '21' }, start: { down: 0, team: { id: 'h' } }, end: { down: 0 }
                        })
                    ]
                },
                {
                    id: 'd2',
                    plays: [
                        play('p5', 500, 29, 28, 4, '2:00', {
                            scoringPlay: false, type: { id: '53' },
                            start: { down: 0, team: { id: 'h' } }, end: { down: 1, team: { id: 'a' } }
                        })
                    ]
                }
            ]
        },
        scoringPlays: [{
            id: 'p2', homeScore: 29, awayScore: 28, period: { number: 4 }, clock: { displayValue: '2:00' },
            scoringType: { name: 'touchdown' }, type: { id: '67' }, team: { id: 'h' }
        }]
    };
    const facts = W.extractPlayMetrics(summary, { halftime: null, endQ3: { home: 21, away: 28 }, final: { home: 29, away: 28 } });
    assert.equal(W.isPlayMetrics(facts), true);
    assert.equal(facts.leadChangesLowerBound, 1);
    assert.equal(facts.comebackFacts.home.erasedFourthQuarterDeficit, 7);
    assert.equal(facts.comebackFacts.away.erasedFourthQuarterDeficit, 0);
    assert.equal(facts.q4TyingOrGoAhead, true);
    assert.equal(facts.q4ScoreClockUpperBound, 120);
    assert.equal(facts.dramaEvidence.source, 'scoring-play');
});

test('genuine score contradictions after a scoring play remain rejected', () => {
    const baseSummary = () => ({
        header,
        drives: {
            previous: [{
                id: 'd1',
                plays: [
                    play('p1', 100, 31, 24, 4, '10:57', { scoringPlay: false, type: { id: '5' } }),
                    play('p2', 200, 38, 24, 4, '10:11', {
                        scoringPlay: true, scoringType: { name: 'touchdown' }, pointAfterAttempt: { value: 1 },
                        type: { id: '68' }, start: { down: 2, team: { id: 'h' } }
                    }),
                    play('p3', 300, 37, 24, 4, '10:11', {
                        scoringPlay: false, type: { id: '8' }, start: { down: 0, team: { id: 'h' } }, end: { down: 0 }
                    })
                ]
            }]
        },
        scoringPlays: [{
            id: 'p2', homeScore: 38, awayScore: 24, period: { number: 4 }, clock: { displayValue: '10:11' },
            scoringType: { name: 'touchdown' }, type: { id: '68' }, team: { id: 'h' }
        }]
    });
    const ctx = { halftime: { home: 28, away: 10 }, endQ3: { home: 31, away: 17 }, final: { home: 38, away: 24 } };
    const cases = [
        ['wrong drop magnitude', s => { s.drives.previous[0].plays[2].homeScore = 36; }],
        ['opponent score drop', s => { s.drives.previous[0].plays[2].homeScore = 38; s.drives.previous[0].plays[2].awayScore = 23; }],
        ['scrimmage play drop', s => { s.drives.previous[0].plays[2].type.id = '5'; }],
        ['different clock drop', s => { s.drives.previous[0].plays[2].clock.displayValue = '10:10'; }],
        ['different drive drop', s => {
            const p3 = s.drives.previous[0].plays.pop();
            s.drives.previous.push({ id: 'd2', plays: [p3] });
        }],
        ['drop after failed conversion', s => {
            s.drives.previous[0].plays[1].homeScore = 37;
            s.drives.previous[0].plays[1].pointAfterAttempt.value = 0;
            s.scoringPlays[0].homeScore = 37;
            s.drives.previous[0].plays[2].homeScore = 36;
        }]
    ];
    for (const [label, mutate] of cases) {
        const summary = baseSummary();
        mutate(summary);
        const facts = W.extractPlayMetrics(summary, ctx);
        assert.equal(facts.comebackFacts, null, `${label} must reject play history`);
        assert.match(facts.unavailable, /contradicts/, `${label} must report contradiction`);
    }
});

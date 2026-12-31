'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { createAppServer } = require('../server/index');
const { SemanticMatcher } = require('../server/semanticMatcher');

function waitForConnect(socket) {
  if (socket.connected) return Promise.resolve();
  return waitForEvent(socket, 'connect');
}

function waitForEvent(socket, eventName) {
  return new Promise((resolve) => {
    socket.once(eventName, resolve);
  });
}

function waitForHostPhase(hostSocket, phase) {
  return new Promise((resolve) => {
    const handler = (s) => {
      if (s.phase === phase) {
        hostSocket.off('host:state', handler);
        resolve(s);
      }
    };
    hostSocket.on('host:state', handler);
  });
}

function emitWithAck(socket, eventName, payload) {
  return new Promise((resolve) => {
    if (payload === undefined) {
      socket.emit(eventName, resolve);
    } else {
      socket.emit(eventName, payload, resolve);
    }
  });
}

test('HTTP routes, spell suggest, collision, skip vote, and clean shutdown work end-to-end', async () => {
  const srv = createAppServer({
    port: 0,
    readOnlyQuestions: true,
    engineOptions: { shuffle: false },
    semanticMatcher: new SemanticMatcher({
      enableOnnx: false,
      enableGemini: false,
      persistCache: false,
      loadEnv: false,
    }),
  });

  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const host = ioClient(baseUrl, { forceNew: true });
  const p1 = ioClient(baseUrl, { forceNew: true });
  const p2 = ioClient(baseUrl, { forceNew: true });

  try {
    const playRes = await fetch(`${baseUrl}/`);
    assert.equal(playRes.status, 200);
    assert.ok((await playRes.text()).includes('VSTOUPIT DO HRY'));

    const hostRes = await fetch(`${baseUrl}/host`);
    assert.equal(hostRes.status, 200);
    assert.ok((await hostRes.text()).includes('CO NA TO ČEŠI'));

    const infoRes = await fetch(`${baseUrl}/api/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.port, port);
    assert.ok(info.qrDataUrl.startsWith('data:image/png;base64,'));

    await Promise.all([
      waitForConnect(host),
      waitForConnect(p1),
      waitForConnect(p2),
    ]);

    assert.equal((await emitWithAck(host, 'host:join')).ok, true);
    await emitWithAck(host, 'host:updateSettings', {
      mode: 'solo',
      answerSeconds: 25,
      totalRounds: 2,
    });

    assert.equal((await emitWithAck(p1, 'player:join', { name: 'Karel' })).ok, true);
    assert.equal((await emitWithAck(p2, 'player:join', { name: 'Anna' })).ok, true);

    // Rename player in lobby before game starts
    const renameRes = await emitWithAck(p2, 'player:rename', { name: 'Anička' });
    assert.equal(renameRes.ok, true);
    assert.equal(renameRes.name, 'Anička');

    // Spoiler-free "Mysleli jste?" spelling suggestion
    const sug = await emitWithAck(p1, 'player:suggest', { text: 'brambork' });
    assert.ok(Array.isArray(sug.suggestions) && sug.suggestions.length > 0);
    assert.ok(sug.suggestions.some((w) => w.toLowerCase().includes('brambor')));

    // p1 is auto-promoted King, p2 is not
    assert.equal((await emitWithAck(p2, 'king:togglePause')).ok, false);
    assert.equal((await emitWithAck(p1, 'king:startGame')).ok, true);

    // Test pause/resume (via King!) and joker ×2
    assert.equal((await emitWithAck(p1, 'king:togglePause')).paused, true);
    assert.equal((await emitWithAck(p1, 'player:submitAnswer', { text: 'bramborák' })).ok, false);
    assert.equal((await emitWithAck(p1, 'king:togglePause')).paused, false);
    assert.equal((await emitWithAck(p1, 'player:toggleJoker')).active, true);
    assert.equal((await emitWithAck(p2, 'player:toggleShield')).active, true);
    const hintRes = await emitWithAck(p2, 'player:useHint');
    assert.equal(hintRes.ok, true);
    assert.ok(hintRes.hint.maskedText.includes('_'));

    // Register phase listener BEFORE submitting answers to avoid race condition
    const evalPromise = waitForHostPhase(host, 'EVALUATION');
    await emitWithAck(p1, 'player:submitAnswer', { text: 'bramborák' });
    const sub2 = await emitWithAck(p2, 'player:submitAnswer', { text: 'brambork' });
    assert.equal(sub2.allSubmitted, true);

    const state = await evalPromise;
    assert.equal(state.phase, 'EVALUATION');
    assert.equal(state.evaluation.items[0].status, 'collision');
    assert.equal(state.evaluation.items[1].status, 'collision');
    assert.equal(state.evaluation.items[0].jokerUsed, true);
    assert.equal(state.evaluation.items[1].shieldSavedCollision, true);
    assert.ok(state.evaluation.items[1].points > state.evaluation.items[0].basePoints);
    assert.ok(state.quip?.text);

    // Verify host:spotlightSync forwards player:spotlightSync to phones
    const syncReceived = waitForEvent(p1, 'player:spotlightSync');
    const syncPayload = { key: '1-1', done: false, revealedActorIds: [], revealedAnswerIndices: [] };
    assert.equal((await emitWithAck(host, 'host:spotlightSync', syncPayload)).ok, true);
    const syncedMsg = await syncReceived;
    assert.deepEqual(syncedMsg.spotlightSync, syncPayload);
    assert.equal(syncedMsg.hostConnected, true);

    // King spotlight remote events forwarded to host
    const spotActionPromise = waitForEvent(host, 'host:spotlightAction');
    assert.equal((await emitWithAck(p1, 'king:spotlightAction', { action: 'next' })).ok, true);
    assert.deepEqual(await spotActionPromise, { action: 'next' });

    const closeQuipPromise = waitForEvent(host, 'host:spotlightAction');
    assert.equal((await emitWithAck(p1, 'king:spotlightAction', { action: 'closeQuip' })).ok, true);
    assert.deepEqual(await closeQuipPromise, { action: 'closeQuip' });

    // Advance into attempt 2 and verify player:suggest duplicateWarning on already-revealed "bramborák"
    const attempt2Promise = waitForHostPhase(host, 'ANSWERING');
    await emitWithAck(p1, 'king:advance');
    await attempt2Promise;
    const dupCheck = await emitWithAck(p1, 'player:suggest', { text: 'bramborak' });
    assert.equal(dupCheck.duplicateWarning?.type, 'revealed');
    assert.equal(dupCheck.duplicateWarning?.text, 'Bramborák');

    // Finish attempt 2 so we're back in EVALUATION before host:endQuestion
    const eval2Promise = waitForHostPhase(host, 'EVALUATION');
    await emitWithAck(p1, 'player:submitAnswer', { text: 'jidlo' });
    await emitWithAck(p2, 'player:submitAnswer', { text: 'knedlik' });
    await eval2Promise;

    // Test read-only alias learning socket event
    const aliasRes = await emitWithAck(host, 'host:saveAlias', {
      answerIndex: 0,
      rawAlias: 'bramborovy zazrak',
    });
    assert.equal(aliasRes.ok, true);
    assert.equal(aliasRes.added, true);

    // Host cycles Matonoha quip
    const qRes = await emitWithAck(host, 'host:nextQuip');
    assert.equal(qRes.ok, true);
    assert.ok(qRes.quip?.text);

    // Mandatory reveal-remaining step before STANDINGS between Q1 and Q2
    const endRevealRes = await emitWithAck(host, 'host:endQuestion');
    assert.equal(endRevealRes.ok, true);
    assert.equal(endRevealRes.phase, 'EVALUATION');
    assert.equal(endRevealRes.revealedRemainingFirst, true);

    const standingsPromise = waitForHostPhase(host, 'STANDINGS');
    await emitWithAck(host, 'host:advance');
    const stState = await standingsPromise;
    assert.equal(stState.phase, 'STANDINGS');
    assert.equal(stState.question, null);

    const nextQPromise = waitForHostPhase(host, 'ANSWERING');
    await emitWithAck(host, 'host:advance');
    await nextQPromise;

    const skipEvalPromise = waitForHostPhase(host, 'EVALUATION');
    assert.equal((await emitWithAck(p1, 'player:proposeSkip')).resolved, 'pending');
    assert.equal((await emitWithAck(p2, 'player:voteSkip', { agree: true })).resolved, 'passed');

    const skipState = await skipEvalPromise;
    assert.equal(skipState.evaluation.skippedByVote, true);
    assert.equal(skipState.evaluation.skipRefunded, true);

    // Since Q2 was skipped with zero answers, vote-to-continue (>51%, so 2 of 2!) refunds Q2 with a replacement question!
    const replacementPromise = waitForHostPhase(host, 'ANSWERING');
    const vc1 = await emitWithAck(p1, 'player:voteContinue', {});
    assert.equal(vc1.ok, true);
    assert.equal(vc1.passed, false);
    const vcRes = await emitWithAck(p2, 'player:voteContinue', {});
    assert.equal(vcRes.ok, true);
    assert.equal(vcRes.passed, true);
    await replacementPromise;

    // Answer replacement Q2, then end -> GAME_OVER
    const finalEvalPromise = waitForHostPhase(host, 'EVALUATION');
    await emitWithAck(p1, 'player:submitAnswer', { text: 'test' });
    await emitWithAck(p2, 'player:submitAnswer', { text: 'test2' });
    await finalEvalPromise;

    // End replacement Q2 -> mandatory reveal remaining first -> GAME_OVER
    const endQ2Rev = await emitWithAck(host, 'host:endQuestion');
    assert.equal(endQ2Rev.ok, true);
    assert.equal(endQ2Rev.revealedRemainingFirst, true);

    const endRes = await emitWithAck(host, 'host:advance');
    assert.equal(endRes.ok, true);
    assert.equal(endRes.phase, 'GAME_OVER');
  } finally {
    host.close();
    p1.close();
    p2.close();
    await srv.close();
  }
});

test('/api/info exposes publicUrl first and setPublicUrl notifies host', async () => {
  const srv = createAppServer({
    port: 0,
    readOnlyQuestions: true,
    publicUrl: 'https://demo-test.ngrok-free.app/',
  });

  await new Promise((resolve) => srv.server.listen(0, '127.0.0.1', resolve));
  const { port } = srv.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const host = ioClient(baseUrl, { forceNew: true });

  try {
    await waitForConnect(host);
    host.emit('host:join');

    const info1 = await (await fetch(`${baseUrl}/api/info`)).json();
    assert.equal(info1.publicUrl, 'https://demo-test.ngrok-free.app');
    assert.equal(info1.primaryUrl, 'https://demo-test.ngrok-free.app');
    assert.equal(info1.urls[0].isPublic, true);
    assert.ok(String(info1.qrDataUrl).startsWith('data:image/png;base64,'));

    const updatePromise = waitForEvent(host, 'host:networkUpdated');
    srv.setPublicUrl('https://updated-demo.ngrok-free.app');
    const updatedEvt = await updatePromise;
    assert.equal(updatedEvt.publicUrl, 'https://updated-demo.ngrok-free.app');

    const info2 = await (await fetch(`${baseUrl}/api/info`)).json();
    assert.equal(info2.primaryUrl, 'https://updated-demo.ngrok-free.app');
  } finally {
    host.close();
    await srv.close();
  }
});

import WebSocket from 'ws';

const baseUrl = (process.env.LIVE_URL ?? 'https://krikbuzz-live-js1j.onrender.com').replace(/\/$/, '');
const wsUrl = `${baseUrl.replace(/^http/, 'ws')}/ws?matchId=demo`;
const clientCount = Number.parseInt(process.env.CLIENTS ?? '50', 10) || 50;
const timeoutMs = Number.parseInt(process.env.LIVE_TEST_TIMEOUT_MS ?? '15000', 10) || 15000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getDemoSeq() {
  const response = await fetch(`${baseUrl}/api/matches`);
  if (!response.ok) throw new Error(`GET /api/matches returned ${response.status}`);
  const payload = await response.json();
  const match = payload.matches?.find((item) => item.id === 'demo');
  if (!match) throw new Error('The demo match was not present in /api/matches');
  return match.lastSeq;
}

function openClient(since) {
  const ws = new WebSocket(`${wsUrl}&since=${since}`);
  const seen = new Map();
  const openedAt = performance.now();
  let firstBallAt = null;
  let resolveOpen;
  let rejectOpen;
  const opened = new Promise((resolve, reject) => {
    resolveOpen = resolve;
    rejectOpen = reject;
  });
  let rejectBall;
  const ballError = new Promise((_, reject) => {
    rejectBall = reject;
  });
  let onBall = () => {};

  ws.on('open', () => resolveOpen());
  ws.on('error', (error) => {
    rejectOpen(error);
    rejectBall(error);
  });
  ws.on('message', (data) => {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (message.type !== 'ball' || typeof message.seq !== 'number' || seen.has(message.seq)) return;
    seen.set(message.seq, performance.now());
    if (firstBallAt === null) firstBallAt = performance.now();
    onBall(message.seq);
  });

  return {
    ws,
    seen,
    opened,
    ballError,
    get openedAt() {
      return openedAt;
    },
    get firstBallAt() {
      return firstBallAt;
    },
    waitForSeq(seq) {
      if (seen.has(seq)) return Promise.resolve();
      return Promise.race([
        new Promise((resolve) => {
          const previous = onBall;
          onBall = (receivedSeq) => {
            previous(receivedSeq);
            if (receivedSeq >= seq) resolve();
          };
        }),
        ballError,
        sleep(timeoutMs).then(() => {
          throw new Error(`Timed out waiting for ball seq ${seq}`);
        }),
      ]);
    },
  };
}

function closeAll(clients) {
  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN || client.ws.readyState === WebSocket.CONNECTING) {
      client.ws.close();
    }
  }
}

const startedAt = new Date().toISOString();
const initialSeq = await getDemoSeq();
const clients = Array.from({ length: clientCount }, () => openClient(initialSeq));

try {
  await Promise.race([
    Promise.all(clients.map((client) => client.opened)),
    sleep(timeoutMs).then(() => {
      throw new Error(`Timed out opening ${clientCount} WebSocket clients`);
    }),
  ]);

  const readySeq = await getDemoSeq();
  const targetSeq = readySeq + 1;
  const targetStartedAt = performance.now();
  await Promise.race([
    Promise.all(clients.map((client) => client.waitForSeq(targetSeq))),
    sleep(timeoutMs).then(() => {
      throw new Error(`Timed out receiving live ball seq ${targetSeq} on all clients`);
    }),
  ]);

  const receiveTimes = clients.map((client) => client.seen.get(targetSeq)).filter((value) => value !== undefined);
  const fanoutSpreadMs = Math.round((Math.max(...receiveTimes) - Math.min(...receiveTimes)) * 100) / 100;

  const reconnectClient = clients[0];
  reconnectClient.ws.close();
  const nextSeq = targetSeq + 1;
  await Promise.race([
    (async () => {
      while (!clients.slice(1).some((client) => client.seen.has(nextSeq))) {
        await sleep(100);
      }
    })(),
    sleep(timeoutMs).then(() => {
      throw new Error(`Timed out waiting for seq ${nextSeq} after disconnect`);
    }),
  ]);

  const reconnectStart = performance.now();
  const replayClient = openClient(targetSeq);
  await replayClient.opened;
  await replayClient.waitForSeq(nextSeq);
  const replaySeqs = [...replayClient.seen.keys()].filter((seq) => seq > targetSeq).sort((a, b) => a - b);
  const replayPassed = replaySeqs[0] === nextSeq;
  replayClient.ws.close();

  console.log(JSON.stringify({
    startedAt,
    baseUrl,
    clients: clientCount,
    initialSeq,
    readySeq,
    targetSeq,
    allClientsReceivedTarget: clients.every((client) => client.seen.has(targetSeq)),
    fanoutSpreadMs,
    fanoutUnderOneSecond: fanoutSpreadMs < 1000,
    reconnectSince: targetSeq,
    replayedSeqs: replaySeqs.slice(0, 10),
    reconnectFirstBallMs: Math.round((performance.now() - reconnectStart) * 100) / 100,
    reconnectOrdered: replayPassed,
    pass: clients.every((client) => client.seen.has(targetSeq)) && fanoutSpreadMs < 1000 && replayPassed,
    notes: {
      fanoutMeasurement: 'arrival spread for one live ball across all clients',
      reconnectMeasurement: 'first missed sequence after reconnecting with since=<last-seq>',
      targetSelectionMs: Math.round(performance.now() - targetStartedAt),
    },
  }, null, 2));
} finally {
  closeAll(clients);
}

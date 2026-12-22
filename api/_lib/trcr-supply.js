// TRCR supply on Base, read live from the chain.
// total       = totalSupply() (already net of any burns)
// circulating = totalSupply() - balances of the reserve addresses below
// Reserve list = the red rows of the CoinMarketCap Annex B: 4 project Safes, 31 vesting
// contracts and the Safe that owns the QuickSwap liquidity position. Keep it in step with the sheet.
// All reads go through one Multicall3 call, so every number comes from the same block.

const TOKEN = '0x059960D9Cd3cEE9d54Ba8A602D6Ed42b5773B73B';
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const RPCS = ['https://base-rpc.publicnode.com', 'https://mainnet.base.org', 'https://base.drpc.org'];

const RESERVES = [
  // project Safes
  '0xac002fd37691f41e25a5a957f313555285939153', // Treasury Safe (incl. early backers)
  '0x3acd4fab3b8e1f96a1e1d66a618cfc7868d9acd0', // Ecosystem Safe
  '0x0d53ffad7894dbec7e84c5b99dd338fefe607374', // Tracer Foundation Safe
  '0x17d39151d942f92cb91dfae459628c5d399d20b7', // Team and advisors Safe
  '0x6af1c88124520a8c1a70bee3e50fc2403a1b1e81', // liquidity Safe (owns the QuickSwap LP position)
  // vesting contracts
  '0xfe26db7e964db84b8e3353fdc87355502498c658', '0xc4ec35efdf2aa47f2f5dc1f3eca527ae2116808e',
  '0x10275ad29bfe39278018148a5cbacf3f97d4456a', '0x931de4d9393b321ce893ad764f9eef002eb6bc73',
  '0x695b32bdbfe9d3d052e4451504e9a26ba86a2d6c', '0xa3f45d2245fae096e50526de3b5de673dbb4b181',
  '0xd23dfb70faf48f4638027b2910d2360b9df988d0', '0x30c67c7a350a6e4f70e43b3666afeb19f5881db5',
  '0x51f112c8cfe59c5f8e7d073bc85fac5a64a9bb6a', '0xdd3177528bc76622659c4bf6bac0d50fc7f271be',
  '0x60a405cb89318820526a2eef4d684c7987e4d3a2', '0x767c7f7ff93e3a83d5a3c06c4bb8255543262199',
  '0x7f15239d3e5bfdc5bfff840e19c18aee2fee94f3', '0xf96e34da198ba6ca36b4303d57b45c738c4c2947',
  '0xbde5729dccccd7cda7d35a8b3cd0f5256784f275', '0xb126b4bb153018e6e4c82250e48ce2716df94eb7',
  '0x0ee6756bbce50559175137d1b5f79f7dea527535', '0x54d917200653bd0bb346afd5cb25e618d2b12548',
  '0x147751b92570d8e008960f3119f4cd95169ca5f4', '0x8c7d794e95d12c0992c47889700d15024c848a0e',
  '0xcd350625848ecedfdf3b9690dd6445175c328e35', '0xb95ccb8a827af3b167d1d9013059d08e33ad5603',
  '0x912ddde6099e5e499319b8a13a7405ef3d5a705b', '0x9dc6362865f599db8102a2b81ae08a08ddf0b292',
  '0x4db8fa9240dfbc0a5b452015dd11a3b36884f789', '0xd5df7622619f99e09686ffb2ec518547c2d87920',
  '0x7c7e74f90b92c67c8eb39fee09807075d7aa5513', '0x9debeed31ccabe0bceb6b8019c5cf47833afc15e',
  '0x1323fa5cfad953f8d5399f97bf42508c4e04bf1e', '0x64e0b49a713d27c87d7cf6a27ff2899bac9af519',
  '0x189353044438e0c1de73414705c5f5f9df133055',
];

const word = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
const num = (n) => word(n.toString(16));

// Multicall3.aggregate((address target, bytes callData)[]) -> (uint256 blockNumber, bytes[] returnData)
function encodeAggregate(calls) {
  const tuples = calls.map(([target, data]) => {
    const d = data.replace(/^0x/, '');
    const padded = d.padEnd(Math.ceil(d.length / 64) * 64, '0');
    return word(target) + num(64) + num(d.length / 2) + padded;
  });
  let offsets = '', pos = calls.length * 32;
  for (const t of tuples) { offsets += num(pos); pos += t.length / 2; }
  return '0x252dba42' + num(32) + num(calls.length) + offsets + tuples.join('');
}
function decodeAggregate(hex) {
  const h = hex.replace(/^0x/, '');
  const at = (byte) => BigInt('0x' + h.slice(byte * 2, byte * 2 + 64));
  const block = at(0);
  const arr = Number(at(32));
  const n = Number(at(arr));
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = arr + 32 + Number(at(arr + 32 + i * 32));
    if (Number(at(p)) !== 32) throw new Error('unexpected return size');
    out.push(at(p + 32));
  }
  return { block, values: out };
}

async function rpcCall(url, data) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, {
      method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: MULTICALL3, data }, 'latest'] }),
    });
    const j = await r.json();
    if (!j.result || j.result === '0x') throw new Error(JSON.stringify(j.error || j));
    return j.result;
  } finally { clearTimeout(timer); }
}

async function readSupply() {
  const calls = [[TOKEN, '0x18160ddd'], ...RESERVES.map((a) => [TOKEN, '0x70a08231' + word(a)])];
  const data = encodeAggregate(calls);
  let lastErr;
  for (const url of RPCS) {
    try {
      const { block, values } = decodeAggregate(await rpcCall(url, data));
      const total = values[0];
      const reserved = values.slice(1).reduce((s, v) => s + v, 0n);
      return { block, total, circulating: total - reserved };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// wei -> exact decimal TRCR string (18 decimals), no rounding, no trailing zeros
function toUnits(wei) {
  const s = wei.toString().padStart(19, '0');
  const int = s.slice(0, -18), frac = s.slice(-18).replace(/0+$/, '');
  return frac ? `${int}.${frac}` : int;
}

function handler(field) {
  return async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      const s = await readSupply();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
      res.setHeader('X-Base-Block', s.block.toString());
      res.statusCode = 200;
      res.end(toUnits(s[field]));
    } catch (e) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.statusCode = 502;
      res.end(JSON.stringify({ error: 'chain read failed' }));
    }
  };
}

module.exports = { handler, readSupply, toUnits, RESERVES };

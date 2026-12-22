// GET /api/supply/circulating -> TRCR circulating supply on Base as a bare JSON number
module.exports = require('../_lib/trcr-supply.js').handler('circulating');

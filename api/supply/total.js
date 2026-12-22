// GET /api/supply/total -> TRCR total supply on Base as a bare JSON number (e.g. 12500000000)
module.exports = require('../_lib/trcr-supply.js').handler('total');

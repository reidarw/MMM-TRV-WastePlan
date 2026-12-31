const https = require('https');
const node_helper = require('node_helper');

// The endpoints behind trv.no/plan. They replaced wasteplan/v2 for 2027, with new location IDs.
const API_BASE_URL = 'https://trv.no/wp-json/trv/v1';
const REQUEST_TIMEOUT = 15000;

// Icon classes in MMM-TRV-WastePlan.css, by the waste type keys TRV uses.
const SYMBOL_IDS = {
    'restavfall': 15,
    'papp-og-papir': 12,
    'plastemballasje': 14,
    'matavfall': 9,
    'glass-og-metallemballasje': 4,
};

// Flatten TRV's months > collections > fractions to one entry per waste type and date.
function toCalendar(plan) {
    const calendar = [];
    for (const month of plan.months || []) {
        for (const collection of month.collections || []) {
            for (const fraction of collection.fractions || []) {
                calendar.push({
                    dato: collection.date,
                    fraksjon: fraction.label,
                    symbolId: SYMBOL_IDS[fraction.key],
                });
            }
        }
    }
    return calendar.sort((a, b) => a.dato.localeCompare(b.dato));
}

module.exports = node_helper.create({
    socketNotificationReceived: function (notification, payload) {
        if (notification === 'GET_WASTE_PLAN') {
            this.getWastePlan(payload.config.id);
        }
    },

    getWastePlan: function (id) {
        const sendError = (message) => {
            console.error(`MMM-TRV-WastePlan: ${message}`);
            this.sendSocketNotification('WASTE_PLAN', { error: true });
        };

        const req = https.get(`${API_BASE_URL}/tommeplan/${encodeURIComponent(id)}`, (res) => {
            let data = '';
            res.setEncoding('utf8');

            res.on('data', (chunk) => {
                data += chunk;
            });

            res.on('end', () => {
                if (res.statusCode === 404) {
                    sendError(`TRV does not know the id "${id}". IDs changed for 2027, find your new one at ${API_BASE_URL}/adresse-sok?s=Your+Address+12`);
                    return;
                }
                if (res.statusCode !== 200) {
                    sendError(`HTTP error: ${res.statusCode}`);
                    return;
                }

                let calendar;
                try {
                    const plan = JSON.parse(data);
                    if (plan.status !== 'ok') {
                        throw new Error(`status "${plan.status}"`);
                    }
                    calendar = toCalendar(plan);
                } catch (error) {
                    sendError(`Unexpected response from TRV: ${error.message}`);
                    return;
                }
                this.sendSocketNotification('WASTE_PLAN', { calendar });
            });
        });

        req.on('error', (error) => sendError(`Request error: ${error.message}`));

        // destroy() emits 'error', which reports the timeout above.
        req.setTimeout(REQUEST_TIMEOUT, () => {
            req.destroy(new Error('Request timed out'));
        });
    },
});

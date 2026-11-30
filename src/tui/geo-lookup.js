// Child process for GeoIP lookups: prints {ip: location} as JSON and exits, so the
// ~60 MB database is never kept in the interface's memory.
const fs = require("fs");
const file = process.argv[2];
const ips = process.argv.slice(3);
(async () => {
    const out = {};
    try {
        const reader = await require("maxmind").open(file, { watchForUpdates: false, cache: { max: 10 } });
        for (const ip of ips) {
            const r = reader.get(ip);
            if (r && r.location && typeof r.location.latitude === "number") {
                out[ip] = {
                    latitude: r.location.latitude,
                    longitude: r.location.longitude,
                    city: (r.city && r.city.names && r.city.names.en) || "",
                    country: (r.country && r.country.iso_code) || ""
                };
            }
        }
    } catch (e) {
        // unreadable database: no locations
    }
    fs.writeSync(1, JSON.stringify(out));
})();

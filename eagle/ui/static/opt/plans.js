// Living client plans (T-005038): the data read, nothing else. The Clients view and the "Owner records" queue (list/bar/Recorded button)
// were legacy (no tab renders them since the tabs became Money, Hunts, Roosts; UTO-11077 sweep) and are removed.
// The roost detail page still matches a roost to its plan (opt/detail.js), so the read stays.
// Data: GET /api/clients (eagle/clients/clients.py on Ra 127.0.0.1:8099, proxied by the :8797 server).
const EEPlans = (() => {
  async function load() {
    return fetch(EE_URL("/api/clients", Date.now()), {cache: "no-store"}).then(x => { if (!x.ok) throw new Error(x.status); return x.json(); });
  }
  return {load};
})();
window.EEPlans = EEPlans;

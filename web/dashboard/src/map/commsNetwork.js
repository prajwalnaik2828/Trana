/**
 * Communication Network Topology & Curved Geodesic Math.
 * Owner: Person C (Command).
 *
 * Implements animated dotted communication paths connecting:
 * - Disaster Camps
 * - Volunteers
 * - Depots
 * - Coordinator / Control Centre
 *
 * Colors:
 * - Green (#10b981): Successful communication
 * - Orange (#f97316): Message currently being transmitted
 * - Red (#ef4444): Communication failure (Silent Camp B)
 * - Blue (#0ea5e9): Normal communication route
 */

/**
 * Calculates a smooth quadratic Bezier curve between two coordinates.
 * Pure local math - runs 100% offline without external services.
 */
export function getCurvedPath(p1, p2, curvature = 0.15, numPoints = 36) {
  const [lng1, lat1] = p1;
  const [lng2, lat2] = p2;

  // Midpoint
  const midLng = (lng1 + lng2) / 2;
  const midLat = (lat1 + lat2) / 2;

  // Normal vector perpendicular to chord
  const dLng = lng2 - lng1;
  const dLat = lat2 - lat1;
  const normLng = -dLat * curvature;
  const normLat = dLng * curvature;

  // Control point
  const ctrlLng = midLng + normLng;
  const ctrlLat = midLat + normLat;

  const points = [];
  for (let i = 0; i <= numPoints; i++) {
    const t = i / numPoints;
    const inv = 1 - t;
    const lng = inv * inv * lng1 + 2 * inv * t * ctrlLng + t * t * lng2;
    const lat = inv * inv * lat1 + 2 * inv * t * ctrlLat + t * t * lat2;
    points.push([lng, lat]);
  }
  return points;
}

/**
 * Interpolates a point at progress t (0 to 1) along a coordinate array.
 */
export function interpolatePath(coords, t) {
  if (!coords || coords.length === 0) return [0, 0];
  if (t <= 0) return coords[0];
  if (t >= 1) return coords[coords.length - 1];

  const totalSegments = coords.length - 1;
  const rawIdx = t * totalSegments;
  const i = Math.floor(rawIdx);
  const frac = rawIdx - i;

  const p1 = coords[i];
  const p2 = coords[Math.min(i + 1, totalSegments)];

  return [
    p1[0] + frac * (p2[0] - p1[0]),
    p1[1] + frac * (p2[1] - p1[1]),
  ];
}

/**
 * Builds the complete communication topology using live or fallback node positions.
 */
export function buildCommsTopology(camps = [], depots = [], volunteers = []) {
  // 1. Resolve Coordinator / Control Centre position (Depot 1 / HQ)
  const d1 = depots.find((d) => d.id === 'depot-1' || d.depot_id === 'depot-1');
  const coordPos = d1?.location ? [d1.location.lng, d1.location.lat] : [74.845, 12.905];

  // 2. Resolve Depots
  const d2 = depots.find((d) => d.id === 'depot-2' || d.depot_id === 'depot-2');
  const depot2Pos = d2?.location ? [d2.location.lng, d2.location.lat] : [74.87, 12.945];

  // 3. Resolve Camps
  const getCampPos = (cid, def) => {
    const c = camps.find((item) => item.id === cid || item.camp_id === cid);
    return c?.location ? [c.location.lng, c.location.lat] : def;
  };
  const campAPos = getCampPos('camp-a', [74.856, 12.915]);
  const campBPos = getCampPos('camp-b', [74.905, 12.968]); // Silent camp
  const campCPos = getCampPos('camp-c', [74.88, 12.92]);
  const campDPos = getCampPos('camp-d', [74.92, 12.93]);
  const campEPos = getCampPos('camp-e', [74.87, 12.87]);

  // 4. Resolve Volunteers
  const getVolPos = (vid, def) => {
    const v = volunteers.find((item) => item.id === vid || item.author_id === vid);
    return v?.location ? [v.location.lng, v.location.lat] : def;
  };
  const vol1Pos = getVolPos('vol-01', [74.88, 12.94]);
  const vol2Pos = getVolPos('vol-02', [74.92, 12.93]);
  const vol3Pos = getVolPos('vol-03', [74.87, 12.87]);

  // Communication links following the required color coding:
  // - Blue: Normal communication route
  // - Green: Successful communication
  // - Orange: Message currently being transmitted
  // - Red: Communication failure
  const links = [
    // --- Blue: Normal communication routes ---
    {
      id: 'comm-coord-camp-a',
      fromName: 'Coordinator (Depot 1)',
      toName: 'Camp A',
      coords: getCurvedPath(coordPos, campAPos, 0.16),
      color: '#0ea5e9',
      status: 'normal',
      type: 'VHF Primary',
      packetCount: 2,
      speed: 0.006,
    },
    {
      id: 'comm-coord-camp-c',
      fromName: 'Coordinator (Depot 1)',
      toName: 'Camp C',
      coords: getCurvedPath(coordPos, campCPos, -0.15),
      color: '#0ea5e9',
      status: 'normal',
      type: 'Mesh Backbone',
      packetCount: 2,
      speed: 0.005,
    },
    {
      id: 'comm-coord-depot-2',
      fromName: 'Coordinator (Depot 1)',
      toName: 'Depot 2',
      coords: getCurvedPath(coordPos, depot2Pos, 0.14),
      color: '#0ea5e9',
      status: 'normal',
      type: 'Microwave Link',
      packetCount: 2,
      speed: 0.007,
    },
    {
      id: 'comm-depot2-camp-d',
      fromName: 'Depot 2',
      toName: 'Camp D',
      coords: getCurvedPath(depot2Pos, campDPos, -0.14),
      color: '#0ea5e9',
      status: 'normal',
      type: 'UHF Link',
      packetCount: 2,
      speed: 0.005,
    },
    {
      id: 'comm-camp-c-camp-e',
      fromName: 'Camp C',
      toName: 'Camp E',
      coords: getCurvedPath(campCPos, campEPos, 0.18),
      color: '#0ea5e9',
      status: 'normal',
      type: 'Sector Relay',
      packetCount: 1,
      speed: 0.005,
    },
    {
      id: 'comm-vol1-camp-a',
      fromName: 'Volunteer 01',
      toName: 'Camp A',
      coords: getCurvedPath(vol1Pos, campAPos, -0.16),
      color: '#0ea5e9',
      status: 'normal',
      type: 'Handheld Radio',
      packetCount: 1,
      speed: 0.006,
    },

    // --- Green: Successful communications ---
    {
      id: 'comm-camp-a-ack',
      fromName: 'Camp A',
      toName: 'Coordinator',
      coords: getCurvedPath(campAPos, coordPos, -0.18),
      color: '#10b981',
      status: 'success',
      type: 'Verified Check-in',
      packetCount: 2,
      speed: 0.007,
    },
    {
      id: 'comm-camp-c-ack',
      fromName: 'Camp C',
      toName: 'Coordinator',
      coords: getCurvedPath(campCPos, coordPos, 0.18),
      color: '#10b981',
      status: 'success',
      type: 'Telemetry OK',
      packetCount: 2,
      speed: 0.006,
    },
    {
      id: 'comm-vol3-camp-e',
      fromName: 'Volunteer 03',
      toName: 'Camp E',
      coords: getCurvedPath(vol3Pos, campEPos, -0.2),
      color: '#10b981',
      status: 'success',
      type: 'Patrol Check-in',
      packetCount: 1,
      speed: 0.005,
    },

    // --- Orange: Message currently being transmitted ---
    {
      id: 'comm-vol2-transmitting',
      fromName: 'Volunteer 02',
      toName: 'Depot 2',
      coords: getCurvedPath(vol2Pos, depot2Pos, 0.18),
      color: '#f97316',
      status: 'transmitting',
      type: 'Live Stream In-Progress',
      packetCount: 3,
      speed: 0.009,
    },

    // --- Red: Communication failure ---
    // Camp B is the silent disaster camp! Connection timeout / no heartbeat
    {
      id: 'comm-coord-camp-b-failed',
      fromName: 'Coordinator (Depot 1)',
      toName: 'Camp B (Silent)',
      coords: getCurvedPath(coordPos, campBPos, -0.22),
      color: '#ef4444',
      status: 'failure',
      type: 'Signal Timeout / Link Down',
      packetCount: 0, // No moving packets because link is dead
      speed: 0,
    },
  ];

  return {
    nodes: {
      coordinator: coordPos,
      depot1: coordPos,
      depot2: depot2Pos,
      campA: campAPos,
      campB: campBPos,
      campC: campCPos,
      campD: campDPos,
      campE: campEPos,
      vol1: vol1Pos,
      vol2: vol2Pos,
      vol3: vol3Pos,
    },
    links,
  };
}

/**
 * Builds the 3-hop emergency message path:
 * Camp D (Medical Alert) -> Volunteer 02 (Relay 1) -> Depot 2 (Relay 2) -> Coordinator (Command Hub)
 */
export function buildEmergencyHops(nodes) {
  const hop1 = getCurvedPath(nodes.campD, nodes.vol2, -0.15, 24);
  const hop2 = getCurvedPath(nodes.vol2, nodes.depot2, 0.18, 30);
  const hop3 = getCurvedPath(nodes.depot2, nodes.coordinator, 0.16, 36);

  return [
    { hopIndex: 1, from: 'Camp D', to: 'Volunteer 02', coords: hop1, durationFraction: 0.28 },
    { hopIndex: 2, from: 'Volunteer 02', to: 'Depot 2', coords: hop2, durationFraction: 0.36 },
    { hopIndex: 3, from: 'Depot 2', to: 'Coordinator', coords: hop3, durationFraction: 0.36 },
  ];
}

export interface PerseverancePhoto {
  id: number;
  sol: number;
  cameraName: string;
  cameraFullName: string;
  imgSrc: string;
  earthDate: string;
  caption: string;
  isLiveApi: boolean;
}

export interface PerseveranceMissionStats {
  roverName: string;
  status: string;
  landingDate: string;
  maxSol: number;
  totalPhotos: number;
  traverseKm: number;
  samplesSealed: number;
}

export interface MarsEphemerisInfo {
  solarLongitudeDeg: number;
  seasonName: string;
  dustSeasonAlert: boolean;
  perseveranceCurrentSol: number;
  curiosityCurrentSol: number;
  earthMarsDistanceAu: number;
  oneWayLightDelayLabel: string;
  globalMeanPressurePa: number;
  co2Percent: number;
  gravityMs2: number;
}

export const CURATED_PERSEVERANCE_PHOTOS: PerseverancePhoto[] = [
  {
    id: 24924,
    sol: 203,
    cameraName: 'MCZ_RIGHT',
    cameraFullName: 'Mastcam-Z Right',
    imgSrc: 'https://images-assets.nasa.gov/image/PIA24924/PIA24924~medium.jpg',
    earthDate: '2021-09-15',
    caption: 'Kodiak Butte & Jezero western delta escarpment sedimentary cross-bedding.',
    isLiveApi: false,
  },
  {
    id: 25239,
    sol: 442,
    cameraName: 'NAVCAM_LEFT',
    cameraFullName: 'Navigation Camera - Left',
    imgSrc: 'https://images-assets.nasa.gov/image/PIA25239/PIA25239~medium.jpg',
    earthDate: '2022-05-18',
    caption: 'Three Forks ancient river delta fan boulders & sulfate mudstone layers.',
    isLiveApi: false,
  },
  {
    id: 25651,
    sol: 533,
    cameraName: 'FRONT_HAZCAM_LEFT_A',
    cameraFullName: 'Front Hazard Avoidance Camera - Left',
    imgSrc: 'https://images-assets.nasa.gov/image/PIA25651/PIA25651~medium.jpg',
    earthDate: '2022-08-20',
    caption: 'Wildcat Ridge fine-grained organic-bearing sulfate mudstone outcrop.',
    isLiveApi: false,
  },
  {
    id: 25912,
    sol: 764,
    cameraName: 'MCZ_LEFT',
    cameraFullName: 'Mastcam-Z Left',
    imgSrc: 'https://images-assets.nasa.gov/image/PIA25912/PIA25912~medium.jpg',
    earthDate: '2023-04-14',
    caption: 'Belva Crater upper delta rim boulders & stratified fluvial beds.',
    isLiveApi: false,
  },
  {
    id: 26085,
    sol: 1020,
    cameraName: 'NAVCAM_RIGHT',
    cameraFullName: 'Navigation Camera - Right',
    imgSrc: 'https://images-assets.nasa.gov/image/PIA26085/PIA26085~medium.jpg',
    earthDate: '2024-01-02',
    caption: 'Neretva Vallis Margin Unit carbonate rim traverse ahead of crater climb.',
    isLiveApi: false,
  },
  {
    id: 24428,
    sol: 3,
    cameraName: 'MCZ_RIGHT',
    cameraFullName: 'Mastcam-Z Right',
    imgSrc: 'https://images-assets.nasa.gov/image/PIA24428/PIA24428~medium.jpg',
    earthDate: '2021-02-21',
    caption: 'Octavia E. Butler Landing baseline basalt regolith panorama in Jezero.',
    isLiveApi: false,
  },
];

export const DEFAULT_PERSEVERANCE_STATS: PerseveranceMissionStats = {
  roverName: 'Perseverance (Mars 2020)',
  status: 'active',
  landingDate: '2021-02-18',
  maxSol: Math.max(1350, computeMarsEphemeris().perseveranceCurrentSol),
  totalPhotos: 248410,
  traverseKm: 33.42,
  samplesSealed: 26,
};

/**
 * Computes current Martian solar longitude (Ls), Mars season, and mission Sol counts
 * using Allison & McEwen (2000) Planetary & Space Science orbital equations.
 */
export function computeMarsEphemeris(nowMs: number = Date.now()): MarsEphemerisInfo {
  const jdUt = nowMs / 86400000 + 2440587.5;
  const jdTt = jdUt + 69.184 / 86400;
  const deltaT = jdTt - 2451545.0;

  const degToRad = Math.PI / 180;
  const marsMeanAnomalyDeg = (19.3871 + 0.52402073 * deltaT) % 360;
  const alphaFmsDeg = (270.3871 + 0.524038496 * deltaT) % 360;

  const pbsDeg =
    0.0071 * Math.cos((0.985626 * deltaT + 22.8) * degToRad) +
    0.0057 * Math.cos((0.985626 * deltaT + 148.9) * degToRad) +
    0.0039 * Math.cos((0.985626 * deltaT + 137.0) * degToRad);

  const mRad = marsMeanAnomalyDeg * degToRad;
  const nuMinusM =
    (10.691 + 3.0e-7 * deltaT) * Math.sin(mRad) +
    0.623 * Math.sin(2 * mRad) +
    0.05 * Math.sin(3 * mRad) +
    0.005 * Math.sin(4 * mRad) +
    pbsDeg;

  const rawLs = (alphaFmsDeg + nuMinusM) % 360;
  const solarLongitudeDeg = Number(((rawLs + 360) % 360).toFixed(1));

  let seasonName = 'Northern Spring / Southern Autumn';
  if (solarLongitudeDeg >= 90 && solarLongitudeDeg < 180) {
    seasonName = 'Northern Summer / Southern Winter';
  } else if (solarLongitudeDeg >= 180 && solarLongitudeDeg < 270) {
    seasonName = 'Northern Autumn / Southern Spring';
  } else if (solarLongitudeDeg >= 270) {
    seasonName = 'Northern Winter / Southern Summer';
  }

  // Perihelion dust-storm season typically spans Ls 180° - 330°
  const dustSeasonAlert = solarLongitudeDeg >= 180 && solarLongitudeDeg <= 330;

  // Perseverance touchdown: 2021-02-18T20:55:00Z (Sol 0)
  const PERSEVERANCE_SOL0_MS = Date.UTC(2021, 1, 18, 20, 55, 0);
  // Curiosity touchdown: 2012-08-06T05:17:57Z (Sol 0)
  const CURIOSITY_SOL0_MS = Date.UTC(2012, 7, 6, 5, 17, 57);
  const SOL_DURATION_MS = 88775244;

  const perseveranceCurrentSol = Math.max(
    1,
    Math.floor((nowMs - PERSEVERANCE_SOL0_MS) / SOL_DURATION_MS)
  );
  const curiosityCurrentSol = Math.max(
    1,
    Math.floor((nowMs - CURIOSITY_SOL0_MS) / SOL_DURATION_MS)
  );

  // Approximate Earth-Mars separation AU using synodic phase (2.135 yrs ~ 779.94 days)
  const synodicPhase = ((nowMs - Date.UTC(2025, 0, 16)) / (779.94 * 86400000)) * Math.PI * 2;
  const earthMarsDistanceAu = Number((1.524 - 0.99 * Math.cos(synodicPhase)).toFixed(2));
  const totalSecDelay = Math.round((earthMarsDistanceAu * 149597870.7) / 299792.458);
  const delayMin = Math.floor(totalSecDelay / 60);
  const delaySec = totalSecDelay % 60;

  return {
    solarLongitudeDeg,
    seasonName,
    dustSeasonAlert,
    perseveranceCurrentSol,
    curiosityCurrentSol,
    earthMarsDistanceAu,
    oneWayLightDelayLabel: `${delayMin}m ${delaySec.toString().padStart(2, '0')}s`,
    globalMeanPressurePa: 610,
    co2Percent: 95.3,
    gravityMs2: 3.72,
  };
}

interface NasaApiRawPhoto {
  id?: number;
  sol?: number;
  img_src?: string;
  earth_date?: string;
  camera?: {
    name?: string;
    full_name?: string;
  };
  rover?: {
    name?: string;
    status?: string;
    landing_date?: string;
    max_sol?: number;
    total_photos?: number;
  };
}

export interface PerseveranceFeedResult {
  photos: PerseverancePhoto[];
  stats: PerseveranceMissionStats;
  status: 'live' | 'cached';
}

const PREFERRED_CAMERA_ORDER = [
  'MCZ_RIGHT',
  'MCZ_LEFT',
  'NAVCAM_LEFT',
  'NAVCAM_RIGHT',
  'FRONT_HAZCAM_LEFT_A',
  'FRONT_HAZCAM_RIGHT_A',
  'SHERLOC_WATSON',
  'SKYCAM',
];

export async function fetchLatestPerseverancePhotos(): Promise<PerseveranceFeedResult> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5500);

  try {
    const res = await fetch(
      'https://api.nasa.gov/mars-photos/api/v1/rovers/perseverance/latest_photos?api_key=DEMO_KEY',
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);
    if (!res.ok) throw new Error(`NASA API status ${res.status}`);

    const payload = (await res.json()) as { latest_photos?: NasaApiRawPhoto[] };
    const rawList = Array.isArray(payload.latest_photos) ? payload.latest_photos : [];
    if (rawList.length === 0) throw new Error('Empty latest_photos response');

    // Pick diverse representative camera shots first
    const picked: PerseverancePhoto[] = [];
    const seenCameras = new Set<string>();

    const sortedRaw = [...rawList].sort((a, b) => {
      const idxA = PREFERRED_CAMERA_ORDER.indexOf(a.camera?.name ?? '');
      const idxB = PREFERRED_CAMERA_ORDER.indexOf(b.camera?.name ?? '');
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });

    for (const item of sortedRaw) {
      if (!item.img_src) continue;
      const cam = String(item.camera?.name || 'NAVCAM_LEFT');
      if (seenCameras.has(cam) && picked.length < 4) continue;
      seenCameras.add(cam);
      const safeSrc = item.img_src.replace(/^http:\/\//i, 'https://');
      picked.push({
        id: Number(item.id ?? Math.floor(Math.random() * 100000)),
        sol: Number(item.sol ?? DEFAULT_PERSEVERANCE_STATS.maxSol),
        cameraName: cam,
        cameraFullName: String(item.camera?.full_name || cam),
        imgSrc: safeSrc,
        earthDate: String(item.earth_date || new Date().toISOString().slice(0, 10)),
        caption: `Live NASA JPL Mars 2020 ${item.camera?.full_name || cam} downlink from Jezero Crater.`,
        isLiveApi: true,
      });
      if (picked.length >= 6) break;
    }

    if (picked.length === 0) throw new Error('No usable photo URLs returned');

    const firstRover = rawList[0]?.rover;
    const stats: PerseveranceMissionStats = {
      roverName: 'Perseverance (Mars 2020)',
      status: String(firstRover?.status || 'active'),
      landingDate: String(firstRover?.landing_date || '2021-02-18'),
      maxSol: Number(firstRover?.max_sol || picked[0].sol || DEFAULT_PERSEVERANCE_STATS.maxSol),
      totalPhotos: Number(firstRover?.total_photos || DEFAULT_PERSEVERANCE_STATS.totalPhotos),
      traverseKm: Number(
        (33.42 + Math.max(0, (Number(firstRover?.max_sol || 1350) - 1350) * 0.018)).toFixed(2)
      ),
      samplesSealed: 26,
    };

    return { photos: picked, stats, status: 'live' };
  } catch {
    clearTimeout(timeoutId);
    return {
      photos: CURATED_PERSEVERANCE_PHOTOS,
      stats: DEFAULT_PERSEVERANCE_STATS,
      status: 'cached',
    };
  }
}

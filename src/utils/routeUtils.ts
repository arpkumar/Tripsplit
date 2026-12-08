import type { TravelMode, TripStop } from '../types/trip';

export interface StopTravelGuide {
  city: string;
  places: string[];
  localFood: string[];
  typicalStay: string;
}

const CURATED_GUIDES: Record<string, StopTravelGuide> = {
  delhi: {
    city: 'Delhi',
    places: ['Humayun Tomb', 'India Gate & Kartavya Path', 'Chandni Chowk', 'Qutub Minar'],
    localFood: ['Chole Bhature', 'Paranthe Wali Gali', 'Butter Chicken', 'Aloo Chaat'],
    typicalStay: '1–2 days',
  },
  jaipur: {
    city: 'Jaipur',
    places: ['Amber Fort', 'Hawa Mahal', 'Nahargarh Fort Sunset', 'City Palace & Jantar Mantar'],
    localFood: ['Dal Baati Churma', 'Pyaaz Kachori', 'Ghewar', 'Lassi at MI Road'],
    typicalStay: '2 days',
  },
  ajmer: {
    city: 'Ajmer',
    places: ['Ajmer Sharif Dargah', 'Ana Sagar Lake', 'Adhai Din Ka Jhonpra', 'Taragarh Fort'],
    localFood: ['Kadhi Kachori', 'Sohan Halwa', 'Mawa Kachori'],
    typicalStay: 'Half day – 1 day',
  },
  pushkar: {
    city: 'Pushkar',
    places: ['Pushkar Lake & Ghats', 'Brahma Temple', 'Savitri Mata Ropeway', 'Desert Sunset Camp'],
    localFood: ['Malpua & Rabri', 'Falafel Wraps at Rooftop Cafes', 'Kachori Chaat'],
    typicalStay: '1 day',
  },
  udaipur: {
    city: 'Udaipur',
    places: ['City Palace', 'Lake Pichola Boat Ride', 'Ambrai Ghat', 'Monsoon Palace (Sajjangarh)'],
    localFood: ['Gatte Ki Sabzi', 'Mirchi Bada', 'Laal Maas', 'Kulfi Falooda'],
    typicalStay: '2 days',
  },
  jodhpur: {
    city: 'Jodhpur',
    places: ['Mehrangarh Fort', 'Jaswant Thada', 'Blue City Old Lanes', 'Clock Tower Market'],
    localFood: ['Mirchi Vada', 'Makhaniya Lassi', 'Mawa Kachori'],
    typicalStay: '2 days',
  },
  goa: {
    city: 'Goa',
    places: ['Fort Aguada', 'Fontainhas Latin Quarter', 'Palolem Beach', 'Dudhsagar Falls'],
    localFood: ['Goan Fish Curry', 'Bebinca', 'Xacuti', 'Poi Bread'],
    typicalStay: '3–4 days',
  },
  manali: {
    city: 'Manali',
    places: ['Solang Valley', 'Old Manali Cafes', 'Atal Tunnel & Sissu', 'Hadimba Temple'],
    localFood: ['Siddu', 'Trout Fish', 'Tibetan Thukpa'],
    typicalStay: '2–3 days',
  },
  mumbai: {
    city: 'Mumbai',
    places: ['Marine Drive', 'Gateway of India', 'Kala Ghoda Art District', 'Bandra Fort'],
    localFood: ['Vada Pav', 'Pav Bhaji', 'Bombay Sandwich', 'Bun Maska & Irani Chai'],
    typicalStay: '2 days',
  },
  bengaluru: {
    city: 'Bengaluru',
    places: ['Cubbon Park', 'Lalbagh Botanical Garden', 'Indiranagar', 'Commercial Street'],
    localFood: ['Benne Masala Dosa', 'Filter Coffee', 'Bisi Bele Bath'],
    typicalStay: '2 days',
  },
};

const KNOWN_LEG_MINUTES: Record<string, Record<Partial<TravelMode>, number>> = {
  'delhi->jaipur': { train: 270, car: 300, bus: 330, flight: 60, bike: 360, walking: 3400, ferry: 0, none: 0 },
  'jaipur->ajmer': { car: 135, train: 120, bus: 160, bike: 165, flight: 0, walking: 1700, ferry: 0, none: 0 },
  'ajmer->pushkar': { car: 35, bike: 35, bus: 45, walking: 190, train: 0, flight: 0, ferry: 0, none: 0 },
  'jaipur->pushkar': { car: 165, bus: 195, bike: 200, train: 160, flight: 0, walking: 1900, ferry: 0, none: 0 },
  'pushkar->udaipur': { bus: 360, car: 315, bike: 390, train: 340, flight: 0, walking: 3500, ferry: 0, none: 0 },
  'ajmer->udaipur': { train: 280, bus: 330, car: 290, bike: 360, flight: 0, walking: 3300, ferry: 0, none: 0 },
};

export function getStopTravelGuide(stopName: string): StopTravelGuide {
  const key = stopName.trim().toLowerCase();
  for (const [knownKey, guide] of Object.entries(CURATED_GUIDES)) {
    if (key.includes(knownKey)) {
      return guide;
    }
  }
  return {
    city: stopName.trim() || 'Stop',
    places: ['Local Heritage Quarter', 'Central Market & Walk', 'Scenic Sunset Viewpoint'],
    localFood: ['Regional Thali / Specialty Plate', 'Local Street Tea & Snacks', 'Traditional Dessert'],
    typicalStay: '1 day',
  };
}

export function estimateLegTravelMinutes(fromName: string, toName: string, mode: TravelMode): number {
  if (mode === 'none') return 0;
  const forward = `${fromName.trim().toLowerCase()}->${toName.trim().toLowerCase()}`;
  const reverse = `${toName.trim().toLowerCase()}->${fromName.trim().toLowerCase()}`;
  const table = KNOWN_LEG_MINUTES[forward] || KNOWN_LEG_MINUTES[reverse];
  if (table && table[mode] > 0) {
    return table[mode];
  }
  switch (mode) {
    case 'flight':
      return 90;
    case 'train':
      return 240;
    case 'car':
      return 180;
    case 'bus':
      return 260;
    case 'bike':
      return 150;
    case 'ferry':
      return 120;
    case 'walking':
      return 60;
    default:
      return 120;
  }
}

export function formatTravelDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return '—';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Sorts stops by `orderIndex` deterministically and guarantees sequential 0..N-1 indices
 * plus `travelModeFromPrev: 'none'` for index 0.
 */
export function normalizeStopSequence(stops: TripStop[]): TripStop[] {
  const sorted = [...stops].sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
  return sorted.map((stop, idx) => ({
    ...stop,
    orderIndex: idx,
    travelModeFromPrev: idx === 0 ? 'none' : stop.travelModeFromPrev === 'none' ? 'car' : stop.travelModeFromPrev,
    estimatedTravelMinutes:
      idx === 0
        ? 0
        : stop.estimatedTravelMinutes > 0
          ? stop.estimatedTravelMinutes
          : estimateLegTravelMinutes(sorted[idx - 1].name, stop.name, stop.travelModeFromPrev === 'none' ? 'car' : stop.travelModeFromPrev),
  }));
}

/**
 * Inserts a new stop at a specific position (including between two existing stops),
 * recalculates sequential orderIndex values, updates travel modes and versions cleanly.
 */
export function insertStopAt(
  existingStops: TripStop[],
  insertIndex: number,
  newStopInput: Omit<TripStop, 'orderIndex' | 'version' | 'createdAt' | 'updatedAt'>,
  nowIso: string
): TripStop[] {
  const normalized = normalizeStopSequence(existingStops);
  const clampedIndex = Math.max(0, Math.min(insertIndex, normalized.length));

  const newStop: TripStop = {
    ...newStopInput,
    orderIndex: clampedIndex,
    travelModeFromPrev:
      clampedIndex === 0
        ? 'none'
        : newStopInput.travelModeFromPrev === 'none'
          ? 'car'
          : newStopInput.travelModeFromPrev,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const next = [...normalized];
  next.splice(clampedIndex, 0, newStop);

  return next.map((stop, idx) => {
    const mode: TravelMode = idx === 0 ? 'none' : stop.travelModeFromPrev === 'none' ? 'car' : stop.travelModeFromPrev;
    const prevName = idx > 0 ? next[idx - 1].name : '';
    const changedOrder = stop.orderIndex !== idx || stop.travelModeFromPrev !== mode;
    const isNew = stop.id === newStop.id;
    const estimatedTravelMinutes =
      idx === 0
        ? 0
        : isNew || idx === clampedIndex + 1
          ? estimateLegTravelMinutes(prevName, stop.name, mode)
          : stop.estimatedTravelMinutes;

    return {
      ...stop,
      orderIndex: idx,
      travelModeFromPrev: mode,
      estimatedTravelMinutes,
      version: isNew ? 1 : changedOrder ? stop.version + 1 : stop.version,
      updatedAt: isNew || changedOrder ? nowIso : stop.updatedAt,
    };
  });
}

/**
 * Reorders a stop from `fromIndex` to `toIndex`, updating versions & travelModeFromPrev safely.
 */
export function reorderStops(
  existingStops: TripStop[],
  fromIndex: number,
  toIndex: number,
  updatedBy: string,
  nowIso: string
): TripStop[] {
  const normalized = normalizeStopSequence(existingStops);
  if (
    fromIndex < 0 ||
    fromIndex >= normalized.length ||
    toIndex < 0 ||
    toIndex >= normalized.length ||
    fromIndex === toIndex
  ) {
    return normalized;
  }

  const next = [...normalized];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  return next.map((stop, idx) => {
    const mode: TravelMode = idx === 0 ? 'none' : stop.travelModeFromPrev === 'none' ? 'car' : stop.travelModeFromPrev;
    const prevName = idx > 0 ? next[idx - 1].name : '';
    const changed = stop.orderIndex !== idx || stop.travelModeFromPrev !== mode;
    return {
      ...stop,
      orderIndex: idx,
      travelModeFromPrev: mode,
      estimatedTravelMinutes: idx === 0 ? 0 : estimateLegTravelMinutes(prevName, stop.name, mode),
      version: changed ? stop.version + 1 : stop.version,
      updatedBy: changed ? updatedBy : stop.updatedBy,
      updatedAt: changed ? nowIso : stop.updatedAt,
    };
  });
}

/**
 * Updates the travel mode for the journey arriving at `stopId` (leg from previous stop to `stopId`).
 */
export function updateLegTravelMode(
  existingStops: TripStop[],
  stopId: string,
  newMode: TravelMode,
  updatedBy: string,
  nowIso: string
): TripStop[] {
  const normalized = normalizeStopSequence(existingStops);
  return normalized.map((stop, idx) => {
    if (stop.id !== stopId || idx === 0) return stop;
    const prevName = normalized[idx - 1].name;
    return {
      ...stop,
      travelModeFromPrev: newMode,
      estimatedTravelMinutes: estimateLegTravelMinutes(prevName, stop.name, newMode),
      version: stop.version + 1,
      updatedBy,
      updatedAt: nowIso,
    };
  });
}

/**
 * Removes a stop by ID and normalizes the remaining sequence cleanly.
 */
export function removeStopById(
  existingStops: TripStop[],
  stopId: string,
  updatedBy: string,
  nowIso: string
): TripStop[] {
  const normalized = normalizeStopSequence(existingStops);
  const filtered = normalized.filter((s) => s.id !== stopId);
  return filtered.map((stop, idx) => {
    const mode: TravelMode = idx === 0 ? 'none' : stop.travelModeFromPrev === 'none' ? 'car' : stop.travelModeFromPrev;
    const changed = stop.orderIndex !== idx || stop.travelModeFromPrev !== mode;
    return {
      ...stop,
      orderIndex: idx,
      travelModeFromPrev: mode,
      estimatedTravelMinutes: idx === 0 ? 0 : estimateLegTravelMinutes(filtered[idx - 1].name, stop.name, mode),
      version: changed ? stop.version + 1 : stop.version,
      updatedBy: changed ? updatedBy : stop.updatedBy,
      updatedAt: changed ? nowIso : stop.updatedAt,
    };
  });
}

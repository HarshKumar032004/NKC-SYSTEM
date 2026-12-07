export const ROOM_TYPES = [
  'CLASSROOM',
  'SCIENCE_LAB',
  'COMPUTER_LAB',
  'SEMINAR_HALL',
  'AUDITORIUM',
  'LIBRARY',
  'OFFICE',
  'OTHER',
] as const;

export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_TYPE_LABELS: Record<RoomType, string> = {
  CLASSROOM: 'Classroom',
  SCIENCE_LAB: 'Science Lab',
  COMPUTER_LAB: 'Computer Lab',
  SEMINAR_HALL: 'Seminar Hall',
  AUDITORIUM: 'Auditorium',
  LIBRARY: 'Library',
  OFFICE: 'Office',
  OTHER: 'Other',
};

export const ROOM_FACILITY_PRESETS = [
  'AC',
  'Projector',
  'Smartboard',
  'WiFi',
  'Audio System',
  'Lab Equipment',
  'CCTV',
  'Whiteboard',
] as const;

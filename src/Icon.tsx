const PATHS = {
  home: 'M3 11.500 12 4l9 7.500V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  games: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  friends: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M2.500 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.200M18 14.500c2.100.900 3.500 2.900 3.500 5.500',
  chat: 'M4 4.500h16a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V5.500a1 1 0 0 1 1-1M8 9h8M8 12.500h5',
  room: 'M4 21V4.500a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1V21M2.500 21h19M15 8h4a1 1 0 0 1 1 1v12M11.500 12v1.500',
  close: 'M6 6l12 12M18 6 6 18',
  star: 'm12 3 2.700 5.800 6.300.800-4.600 4.400 1.200 6.300L12 17.200 6.400 20.300 7.600 14 3 9.600l6.300-.800z',
  search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13M15.500 15.500 21 21',
  back: 'M15 5l-7 7 7 7',
  play: 'M7 4.500v15l12.500-7.500z',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21',
  micOff: 'M15 10V6a3 3 0 0 0-5.700-1.300M9 9v2a3 3 0 0 0 4.500 2.600M5.500 11a6.500 6.500 0 0 0 10.200 5.300M18.500 11a6.500 6.500 0 0 1-.600 2.700M12 17.500V21M4 4l16 16',
} as const;

export function Icon({ name, filled }: { name: keyof typeof PATHS; filled?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      <path d={PATHS[name]} />
    </svg>
  );
}

const paths = {
  study: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
  exam: 'M5 5h7M5 10h4M5 15h2M3 20h16m-9-4 1-4 8-8 3 3-8 8-4 1Zm7-10 3 3',
  notes: 'M6 3h12v18l-6-4-6 4ZM9 9l2 2 4-4',
  chart: 'M4 20h16M6 16v-6m6 6V4m6 12V7',
  admin: 'M12 2 3 6v6q1 7 9 10 8-3 9-10V6ZM8 12l3 3 5-6',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-1a8 6 0 0 1 16 0v1Z',
  close: 'M6 6l12 12M6 18 18 6',
  right: 'M9 5l7 7-7 7',
  back: 'M20 12H4m7 7-7-7 7-7',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  next: 'M4 12h16m-7-7 7 7-7 7',
  check: 'M5 12l5 5 9-10',
  flag: 'M5 21V4q3-2 7 0t7 0v10q-3 2-7 0t-7 0',
  add: 'M9 3H5v18l7-5 7 5v-8m-4-7h7m-3.5-3.5v7',
};

export function NotebookIcon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

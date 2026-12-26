const icons = {
  filter: 'M1.5 2.5h13L9.5 8v5.5l-3-1.6V8Z',
  tag: 'M2 2h6l6.5 6.5-6 6L2 8zM6 5a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  clear: 'M2 2v4h4M2 6a6 6 0 1 1 0 4',
  bell: 'M4 11V7a4 4 0 0 1 8 0v4l1.25 1.5H2.75z M6.5 14a1.6 1.6 0 0 0 3 0',
  inbox: 'M1 9l3-6h8l3 6v4H1z M1 9h4l1.5 2h3L11 9h4',
  read: 'M1 9l2.5 2.5 6-7M6 9l2.5 2.5 6-7',
  search: 'M11.5 7A4.75 4.75 0 1 1 2 7a4.75 4.75 0 1 1 9.5 0M10.3 10.3l4 4',
  close: 'M4 4l8 8m0-8-8 8',
  enter: 'M14 3v6H2m4-4L2 9l4 4',
  dependency: 'M2 2h4v4H2zM10 10h4v4h-4zM4 6v6h6M7 9l3 3-3 3',
  checklist: 'm1 4 1.5 1.5L5 2.5M7 4h8m-14 7 1.5 1.5 2.5-3M7 11h8',
  chat: 'M2 3h12v9H7l-4.5 3v-3H2zM5 6h6M5 9h3',
  attach:
    'M5 8.5 10 3a3 3 0 0 1 4 4l-6 6a4 4 0 0 1-6-6l5-5M4.6 9l5.5-5a1 1 0 0 1 2 2l-5.5 5a1.5 1.5 0 0 1-2-2',
  link: 'M7 5l2-2a3.5 3.5 0 0 1 5 5l-2 2M9 11l-2 2a3.5 3.5 0 0 1-5-5l2-2M5.5 10.5l5-5',
  folder: 'M1 3h5l2 2h7v8H1z',
  trash: 'M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 7v4M9 7v4',
  external: 'M6 3H2v11h11v-4M7 9l7-7m0 5V2H9',
  translate: 'M1 3h8M5 1v2m2 0Q7 8 1 11m2-6q1 3 4 5m1 4 3.5-9 3.5 9m-6-3h5',
  tune: 'M1.5 4h3m4 0h6M1.5 12h6m4 0h3M8.5 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11.5 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  invite:
    'M8.5 5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M1 14a4.8 4.8 0 0 1 9.6 0M13 4v5m-2.5-2.5h5',
  shield: 'M8 1l6 3v3q0 5-6 8-6-3-6-8V4zM5 8l2 2 4-4',
  warning: 'M8 1.5 15 14H1ZM8 6v3m0 2.5v.1',
  info: 'M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M8 7v4M8 4.7v.1',
  team: 'M8.5 5a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 1 1 5.4 0M1 14a4.8 4.8 0 0 1 9.6 0M10.5 2.7a2.5 2.5 0 0 1 0 4.8M12 9.5q3 1 3 4.5',
  transfer: 'M2 5h12m-3-3 3 3-3 3M14 11H2l3-3m-3 3 3 3',
  download: 'M2 10v4h12v-4M8 11V2m-3.5 5.5L8 11l3.5-3.5',
  picture: 'M1.5 4.5H5L6 2h4l1 2.5h3.5V14h-13ZM11 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  upload: 'M2 10v4h12v-4M8 11V2M4.5 5.5 8 2l3.5 3.5',
  globe: 'M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M1.5 8h13M8 1.5Q2 8 8 14.5Q14 8 8 1.5Z',
  key: 'M6 4a4.25 4.25 0 1 1 3.5 6L5 14.5H1.5v-3L6 7M10.7 5.2h.15',
  play: 'M5 3l8 5-8 5Z',
  next: 'm6 4 4 4-4 4',
  mail: 'M1.5 3h13v10h-13zM2 4l6 5 6-5',
  reset: 'M2 2v4h4M2 6a6 6 0 1 1 0 4M8 4.5V8l2 1',
  book: 'M8 4Q5 2 1.5 3v10Q5 12 8 14Q11 12 14.5 13V3Q11 2 8 4v10',
  archive: 'M2 2h12v3H2zM3 5v8h10V5M6.5 8h3',
  add: 'M8 3v10M3 8h10',
  arrow: 'M3 8h10m-5-5 5 5-5 5',
  unlock: 'M3.5 7h9v7h-9zM5 7V5a3 3 0 0 1 6 0M8 10v1',
  lock: 'M3.5 7h9v7h-9zM5 7V5a3 3 0 0 1 6 0v2M8 10v1',
  person: 'M11 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M2.5 14a5.5 5 0 0 1 11 0',
  parent: 'm8 2 7 3.5L8 9 1 5.5Z M1 8l7 3.5L15 8 M1 10.5 8 14l7-3.5',
  code: 'm4.5 5-3 3 3 3 M11.5 5l3 3-3 3 M9.5 2l-3 12',
  assets: 'M8 1 1.8 4.5v7L8 15l6.2-3.5v-7L8 1Z M1.8 4.5 8 8l6.2-3.5 M8 8v7',
  content: 'M3 1.5h7l3 3v10H3Z M9.5 1.5V5H13 M5.5 8h5 M5.5 11H9',
  edit: 'M2 11l9-9 3 3-9 9H2z M9 4l3 3',
  down: 'm4 6 4 4 4-4',
  up: 'M8 14V2m-5 5 5-5 5 5',
  arrowDown: 'M8 2v12m-5-5 5 5 5-5',
  idea: 'M6 14h4M6 11c0-2-3-3-3-5a5 5 0 0 1 10 0c0 2-3 3-3 5z',
  progress: 'M8 4v4l3 2M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0',
  unchanged: 'M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0M5.5 8h5',
  todo: 'M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0',
  overview: 'M2 13V9h2v4zM7 13V3h2v10zM12 13V6h2v7z',
  send: 'M1.5 7 14.5 1.5 9 14.5 7 9zM7 9l7.5-7.5',
  leave: 'M9 2H2v12h7M6 8h9m-3-3 3 3-3 3',
  withdraw: 'M6 3 1.5 7.5 6 12M2 7.5h7a5 5 0 0 1 5 5',
  details: 'M2 2.5h12v11H2zM5 6h6M5 9.5h4',
  breakdown:
    'M5.5 1.5h5V5h-5zM8 5v3M2.75 10.5V8h10.5v2.5M8 8v2.5 M1 10.5h3.5v3H1zM6.25 10.5h3.5v3h-3.5zM11.5 10.5H15v3h-3.5z',
  board: 'M2 2.5h12v11H2z M6 2.5v11m4-11v11',
  review: 'M1 8Q8-2 15 8Q8 18 1 8Z M10 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  done: 'M2 8l4 4 8-8',
  list: 'M6 4h8M6 8h8M6 12h8M2 4h.3M2 8h.3M2 12h.3',
  complete: 'M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0M5 8l2 2 4-4',
  waiting: 'M4 2h8M4 14h8M5 2v3l3 3-3 3v3M11 2v3L8 8l3 3v3',
  blocked: 'M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0M4 4l8 8',
  calendar: 'M2 3.5h12v10H2zM5 2v3m6-3v3M2 6.5h12M5 9.5h.3M8 9.5h.3M11 9.5h.3',
  overdue: 'M2 3.5h12v10H2zM5 2v3m6-3v3M2 6.5h12M8 8v2m0 1.5v.1',
  unassigned: 'M10 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M1.5 14a5.5 5 0 0 1 9-4M11 12h4',
  priority: 'M3 14V2m0 1c3-4 7 4 11 0v7c-4 4-8-4-11 0',
  kinds: 'M2 2h4.5v4.5H2zM9.5 2H14v4.5H9.5zM2 9.5h4.5V14H2zM9.5 9.5H14V14H9.5z',
  map: 'M1.5 3 6 1.5l4 2L14.5 2v11L10 14.5l-4-2L1.5 14zM6 1.5v11m4-9v11',
};

export function CardIcon({ name, size = 14 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}

const trazos = {
  card: <><rect x="2" y="4" width="20" height="16" rx="3" /><path d="M2 9h20M6 15h4" /></>,
  receipt: <path d="M5 3v18l3-2 4 2 4-2 3 2V3l-3 2-4-2-4 2-3-2Zm4 7h6m-6 4h4" />,
  search: <>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m16 16 5 5" />
  </>,
  arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  chart: <>
    <path d="M4 3v18h17M8 16v-5m5 5V6m5 10V9" />
  </>,
  building: <>
    <path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-5h6v5M9 9h.01M15 9h.01M9 12h.01M15 12h.01" />
  </>,
  briefcase: <>
    <rect x="3" y="7" width="18" height="14" rx="2" />
    <path d="M8 7V3h8v4M3 12l9 3 9-3M12 12v5" />
  </>,
  file: <>
    <path d="M14 2H5v20h14V7zM14 2v6h5M8 12h8M8 16h6" />
  </>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  download: <>
    <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
  </>,
  pin: <>
    <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z" />
    <circle cx="12" cy="10" r="2" />
  </>,
  eye: <>
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </>,
  user: <>
    <circle cx="12" cy="7" r="4" />
    <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
  </>,
  check: <path d="m5 12 4 4L19 6" />,
  plus: <path d="M12 4v16M4 12h16" />
};
export default function Icon({
  name,
  ...props
}) {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{trazos[name] || trazos.file}</svg>;
}

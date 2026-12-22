const paths = {
  feed: "M3 4h18v7H3zM3 15h8v5H3zM15 15h6v5h-6z",
  cache: "m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  timer: "M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 13l4-4M10 1h4m5 5 2-2",
  profile: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2c0-7 16-7 16 0v2",
  mountain: "m2 19 7-14 5 9 3-5 5 10zM6 12l3 1 2-3",
  camera: "M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  plus: "M5 12h14M12 5v14",
  close: "M6 6l12 12M18 6 6 18",
  arrow: "M6 18 18 6M6 6h12v12",
  pin: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  database: "M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0M3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0",
  reset: "M4 11a8 8 0 1 1 2 7M4 5v6h6",
  expand: "M4 10V4h6M14 4h6v6M4 14v6h6m4 0h6v-6",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

// The automation screens load their data in the browser, so the page itself is the
// same for every id. Declaring no known ids makes Next build it once per id
// on demand and cache it, instead of running the server on every click, and
// lets `router.prefetch` fetch it ahead.
export function generateStaticParams() {
  return [];
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

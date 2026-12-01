// For the pretend payment and the log-only senders. shortcut: assumes a managed database on any real host;
// revisit if Postgres is ever hosted on the app's own machine.
export function onThisMachine(url: string | undefined): boolean {
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(url ?? "").hostname);
  } catch {
    return false;
  }
}

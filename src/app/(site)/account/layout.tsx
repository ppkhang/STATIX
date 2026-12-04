import SignalBackdrop from "@/components/SignalBackdrop";

/** The same signal art as log in sits behind every account page; it fills the shell's main area. */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SignalBackdrop />
      {children}
    </>
  );
}

/**
 * edb's prebuilt release requires Erlang/OTP 28+ (AGENTS.md §2). `otpVersion` is whatever
 * `erlang:system_info(otp_release)` printed, as read by `toolchain/providers/erl.ts` — typically
 * just the major version ("28"), but parsed loosely in case a minor is included ("28.5").
 */
export function isOtpCompatibleWithEdb(otpVersion: string | undefined): boolean {
  if (!otpVersion) {
    return false;
  }
  const major = Number.parseInt(otpVersion, 10);
  return Number.isInteger(major) && major >= 28;
}

import { LoginForm } from "@/components/auth/login-form";

export default function LoginPage() {
  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <div className="glass-card w-full max-w-md space-y-6 rounded-[28px] p-8 text-white">
        <div className="flex flex-col items-center space-y-3 text-center">
          <div className="relative">
            <div className="absolute inset-0 rounded-full bg-cyan-400/20 blur-2xl" />
            <img
              src="/fundtrack-mark.png"
              alt="FundTrack"
              className="relative h-16 w-16 object-contain drop-shadow-[0_0_18px_rgba(56,189,248,0.45)]"
            />
          </div>
          <div className="space-y-1">
            <h1 className="text-3xl font-bold tracking-tight">
              Fund<span className="text-cyan-300">Track</span>
            </h1>
            <p className="text-sm text-white/60">
              Sign in to access your financial dashboard.
            </p>
          </div>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}

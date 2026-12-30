export function PageLoader({
  title = "Loading...",
  fullScreen = false,
}: {
  title?: string;
  fullScreen?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center space-y-4 ${
        fullScreen ? "min-h-screen w-full" : "min-h-[50vh]"
      }`}
    >
      <div className="relative flex items-center justify-center h-20 w-20">
        <div className="absolute inset-0 rounded-full border-2 border-white/10 border-t-cyan-300 border-r-violet-400 animate-spin" />
        <div className="absolute inset-2 rounded-full bg-cyan-400/15 blur-xl animate-pulse" />
        <img
          src="/fundtrack-mark.png"
          alt="FundTrack"
          className="relative h-10 w-10 object-contain animate-pulse"
        />
      </div>
      {title && <p className="text-white/60 animate-pulse text-sm font-medium">{title}</p>}
    </div>
  );
}

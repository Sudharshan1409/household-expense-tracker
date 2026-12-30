import type { Metadata } from "next";
import { Inter, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { AmplifyProvider } from "@/components/providers/amplify-provider";
import { AuthGuard } from "@/components/auth/auth-guard";
import { Sidebar } from "@/components/navigation/sidebar";
import { BottomNav } from "@/components/navigation/bottom-nav";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HouseholdProvider } from "@/components/providers/household-provider";
import { AppBridgeProvider } from "@/components/providers/app-bridge";
import { PullToRefreshWrapper } from "@/components/ui/pull-to-refresh";
import { ChatBubble } from "@/components/ui/chat-bubble";
import { OfflineBanner } from "@/components/ui/offline-banner";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  preload: false,
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["italic", "normal"],
  variable: "--font-instrument-serif",
  preload: false,
});

export const metadata: Metadata = {
  title: "FundTrack",
  description: "Track your personal & household finances effortlessly.",
  manifest: "/manifest.json",
  icons: {
    icon: "/fundtrack-mark.png",
    apple: "/apple-touch-icon.png",
  },
};

export const viewport = {
  themeColor: "#090a19",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${instrumentSerif.variable}`}
      suppressHydrationWarning
    >
      <body className={`${inter.className} antialiased text-foreground`}>
        <TooltipProvider>
          <AmplifyProvider>
            <ThemeProvider
              attribute="class"
              defaultTheme="dark"
              forcedTheme="dark"
              enableSystem={false}
              disableTransitionOnChange
            >
              <AuthGuard>
                <HouseholdProvider>
                  <AppBridgeProvider>
                    <div className="flex min-h-screen flex-col md:flex-row">
                      <Sidebar />
                      <main className="flex-1 pb-28 md:pb-8 overflow-y-auto">
                        <PullToRefreshWrapper>
                          <div className="container mx-auto p-4 md:p-8 max-w-6xl">
                            {children}
                          </div>
                        </PullToRefreshWrapper>
                      </main>
                      <BottomNav />
                    </div>
                    <OfflineBanner />
                    <ChatBubble />
                  </AppBridgeProvider>
                </HouseholdProvider>
              </AuthGuard>
            </ThemeProvider>
          </AmplifyProvider>
          <Toaster position="top-center" closeButton theme="dark" />
        </TooltipProvider>
      </body>
    </html>
  );
}

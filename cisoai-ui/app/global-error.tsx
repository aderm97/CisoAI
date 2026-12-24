"use client";

export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return (
        <html>
            <body className="bg-background text-foreground flex min-h-screen items-center justify-center">
                <div className="text-center p-8">
                    <h1 className="text-2xl font-bold mb-4 text-siren">Something went wrong</h1>
                    <p className="text-muted-foreground mb-6">{error.message}</p>
                    <button
                        onClick={() => reset()}
                        className="px-6 py-2 bg-primary text-background rounded-sm font-bold"
                    >
                        Try again
                    </button>
                </div>
            </body>
        </html>
    );
}

/** @type {import('next').NextConfig} */
const nextConfig = {
    /* config options here */
    // reactCompiler: true,
    async rewrites() {
        return [
            {
                source: "/api/auth/:path*",
                destination: "/api/auth/:path*", // NextAuth handled by Next.js
            },
            {
                source: "/api/proxy/:path*",
                destination: "/api/proxy/:path*", // Proxy Route handled by Next.js
            },
            {
                source: "/api/:path*",
                destination: process.env.NEXT_PUBLIC_API_URL + "/api/:path*", // All other APIs -> Backend
            },
        ];
    },
};

export default nextConfig;

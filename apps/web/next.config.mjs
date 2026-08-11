/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: [
    "@repurpose/contracts",
    "@repurpose/config",
    "@repurpose/logging",
    "@repurpose/db",
    "@repurpose/auth",
    "@repurpose/ui",
    "@repurpose/providers",
    "@repurpose/token-vault",
  ],
  experimental: {},
};

export default nextConfig;

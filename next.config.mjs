/** @type {import('next').NextConfig} */
const nextConfig = {
  compress: true,
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/": ["./public/mindful-screen-original.html"],
  },
};
export default nextConfig;

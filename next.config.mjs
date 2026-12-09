/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Frontend-only: build ra thư mục tĩnh "out/" để chạy trên bất kỳ web server nội bộ nào
  output: "export",
  images: { unoptimized: true },
};
export default nextConfig;

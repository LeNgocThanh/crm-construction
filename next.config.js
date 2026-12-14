/** @type {import('next').NextConfig} */
const nextConfig = {
  // Upload audio limit
  api: {
    bodyParser: { sizeLimit: '30mb' },
  },

  experimental: {
    // Prisma cần server components external
    serverComponentsExternalPackages: ['@prisma/client', 'prisma'],
  },

  // File upload lưu trên Cloudinary (xem src/lib/cloudinary.ts), không còn thư mục public/uploads
}

module.exports = nextConfig

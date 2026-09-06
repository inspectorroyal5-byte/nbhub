// cloudinary.js
// Handles uploading videos and images to Cloudinary (free cloud storage)
// instead of saving them on the server's local disk, so they survive
// redeploys and restarts.

const cloudinary = require('cloudinary').v2;
const streamifier = require('streamifier');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Uploads a file already sitting in memory (a "buffer") to Cloudinary.
// resourceType should be 'video' for videos, or 'image' for thumbnails/logos.
function uploadBuffer(buffer, resourceType) {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      { resource_type: resourceType, folder: 'nbhub' },
      (err, result) => {
        if (err) return reject(err);
        resolve(result);
      }
    );
    streamifier.createReadStream(buffer).pipe(uploadStream);
  });
}

module.exports = { cloudinary, uploadBuffer };

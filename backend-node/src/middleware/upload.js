import multer from 'multer';
import { env } from '../config/env.js';
import { badRequest } from '../utils/AppError.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_PDF_BYTES,
    files: 1,
  },
  fileFilter(_req, file, cb) {
    // Preliminary check only — Core Java enforces real %PDF- magic bytes & PDFBox integrity!
    const okMime = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (!okMime) {
      return cb(badRequest('INVALID_FILE_TYPE', 'Only PDF files are accepted.'));
    }
    return cb(null, true);
  },
});

export const uploadSinglePdf = (fieldName = 'file') => (req, res, next) => {
  upload.single(fieldName)(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(badRequest('PAYLOAD_TOO_LARGE', `PDF exceeds max size of ${env.MAX_PDF_BYTES} bytes.`));
    }
    return next(err);
  });
};

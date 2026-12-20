import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ensureSeeded } from './src/db/seed.ts';
import { requireAuth, requireRole } from './src/middleware/auth.ts';
import adminRoutes from './src/routes/admin.ts';
import authRoutes from './src/routes/auth.ts';
import classRoutes from './src/routes/classes.ts';
import examRoutes from './src/routes/exams.ts';
import questionRoutes from './src/routes/questions.ts';
import aiQuestionRoutes from './src/routes/aiQuestions.ts';
import practiceRoutes from './src/routes/practice.ts';
import shareExamRoutes from './src/routes/shareExam.ts';
import proctoringAndVariantsRoutes from './src/routes/proctoringAndVariants.ts';
import essayRoutes from './src/routes/essay.ts';
import libraryRoutes from './src/routes/library.ts';
import coursesRoutes from './src/routes/courses.ts';
import parentRoutes from './src/routes/parent.ts';
import organizationRoutes from './src/routes/organization.ts';
import adaptiveRoutes from './src/routes/adaptive.ts';
import qualityAndCollabRoutes from './src/routes/qualityAndCollab.ts';
import platformFeaturesRoutes from './src/routes/platformFeatures.ts';

const app = express();
const PORT = Number(process.env['PORT'] || 3000);
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

for (const sub of ['', 'question-images', 'proctoring', 'essays', 'essays/annotated']) {
  const dir = sub ? path.resolve(UPLOADS_DIR, sub) : UPLOADS_DIR;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

app.use(express.json({ limit: '15mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));

// Lazy seed on first API call (no eager startup pool probes)
app.use('/api', async (_req, _res, next) => {
  await ensureSeeded();
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Safe image upload for teachers (base64 payload -> file inside /uploads)
app.post('/api/uploads/image', requireAuth, requireRole('TEACHER', 'ADMIN'), (req, res) => {
  try {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Định dạng ảnh không hợp lệ. Chỉ hỗ trợ PNG, JPG, WEBP, GIF.' });
      return;
    }
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'Dung lượng ảnh tối đa 2MB.' });
      return;
    }

    const fileName = `${crypto.randomUUID()}.${ext}`;
    const resolved = path.resolve(UPLOADS_DIR, fileName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Đường dẫn tệp không hợp lệ.' });
      return;
    }
    fs.writeFileSync(resolved, buffer);
    res.status(201).json({ url: `/uploads/${fileName}` });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Không thể tải ảnh lên.' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api', aiQuestionRoutes);
app.use('/api', questionRoutes);
app.use('/api', classRoutes);
app.use('/api', practiceRoutes);
app.use('/api', shareExamRoutes);
app.use('/api', proctoringAndVariantsRoutes);
app.use('/api', essayRoutes);
app.use('/api', libraryRoutes);
app.use('/api', coursesRoutes);
app.use('/api', parentRoutes);
app.use('/api', organizationRoutes);
app.use('/api', adaptiveRoutes);
app.use('/api', qualityAndCollabRoutes);
app.use('/api', platformFeaturesRoutes);
app.use('/api', examRoutes);
app.use('/api', adminRoutes);

async function startServer() {
  if (process.env['NODE_ENV'] === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OnThi247 server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

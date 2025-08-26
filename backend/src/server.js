const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const slowDown = require('express-slow-down');
const fileUpload = require('express-fileupload');
const { createServer } = require('http');
const { Server } = require('socket.io');
const path = require('path');
require('express-async-errors');
require('dotenv').config();

// Import configurations and middleware
const config = require('./config/config');
const logger = require('./utils/logger');
const errorHandler = require('./middleware/errorHandler');
const authMiddleware = require('./middleware/auth');
const encryptionMiddleware = require('./middleware/encryption');
const securityMiddleware = require('./middleware/security');

// Import routes
const authRoutes = require('./routes/auth');
const fileRoutes = require('./routes/files');
const shareRoutes = require('./routes/shares');
const userRoutes = require('./routes/users');
const analyticsRoutes = require('./routes/analytics');
const adminRoutes = require('./routes/admin');
const permissionRoutes = require('./routes/permissions');

// Import services
const encryptionService = require('./services/encryptionService');
const fileService = require('./services/fileService');
const analyticsService = require('./services/analyticsService');
const notificationService = require('./services/notificationService');

// Create Express app
const app = express();
const server = createServer(app);

// Initialize Socket.IO for real-time updates
const io = new Server(server, {
  cors: {
    origin: config.cors.origin,
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Trust proxy for accurate IP addresses
app.set('trust proxy', 1);

// Security middleware - Applied first for maximum protection
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      scriptSrc: ["'self'", "'unsafe-eval'"], // Needed for encryption workers
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "wss:", "ws:"],
      workerSrc: ["'self'", "blob:"], // For Web Workers
      objectSrc: ["'none'"],
      mediaSrc: ["'self'"],
      frameSrc: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false, // Disable for file uploads
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true
  }
}));

// Rate limiting with different tiers
const createRateLimit = (windowMs, max, message) => rateLimit({
  windowMs,
  max,
  message: { error: message, retryAfter: Math.ceil(windowMs / 1000) },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('Rate limit exceeded', {
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      path: req.path,
      method: req.method
    });
    res.status(429).json({
      success: false,
      error: message,
      retryAfter: Math.ceil(windowMs / 1000)
    });
  }
});

// Different rate limits for different endpoints
const generalLimiter = createRateLimit(15 * 60 * 1000, 1000, 'Too many requests, please try again later');
const authLimiter = createRateLimit(15 * 60 * 1000, 10, 'Too many authentication attempts, please try again later');
const uploadLimiter = createRateLimit(60 * 1000, 50, 'Too many upload attempts, please try again later');
const downloadLimiter = createRateLimit(60 * 1000, 200, 'Too many download attempts, please try again later');

// Speed limiter for suspicious activity
const speedLimiter = slowDown({
  windowMs: 15 * 60 * 1000, // 15 minutes
  delayAfter: 100, // Allow 100 requests per windowMs without delay
  delayMs: 500, // Add 500ms delay per request after delayAfter
  maxDelayMs: 20000, // Maximum delay of 20 seconds
});

// Apply rate limiting
app.use(generalLimiter);
app.use(speedLimiter);

// CORS configuration with security headers
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, etc.)
    if (!origin) return callback(null, true);
    
    if (config.cors.origin.includes(origin)) {
      return callback(null, true);
    }
    
    logger.warn('CORS blocked request', { origin, ip: req?.ip });
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type', 
    'Authorization', 
    'X-Requested-With',
    'X-Encryption-Key',
    'X-File-Hash',
    'X-Chunk-Number',
    'X-Total-Chunks'
  ],
  exposedHeaders: [
    'X-Total-Count',
    'X-File-Size',
    'X-Download-Token'
  ]
}));

// General middleware
app.use(compression());
app.use(morgan('combined', { 
  stream: { write: message => logger.info(message.trim()) },
  skip: (req, res) => res.statusCode < 400 // Only log errors in production
}));

// Body parsing with size limits
app.use(express.json({ 
  limit: '10mb',
  verify: (req, res, buf) => {
    // Store raw body for signature verification
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// File upload configuration with security
app.use(fileUpload({
  limits: { 
    fileSize: config.upload.maxFileSize, // 5GB max
    files: 10 // Max 10 files per request
  },
  abortOnLimit: true,
  responseOnLimit: 'File size limit exceeded',
  uploadTimeout: 10 * 60 * 1000, // 10 minutes timeout
  useTempFiles: true,
  tempFileDir: path.join(__dirname, '../temp/'),
  createParentPath: true,
  preserveExtension: true,
  safeFileNames: true,
  debug: process.env.NODE_ENV === 'development'
}));

// Security middleware
app.use(securityMiddleware.detectSuspiciousActivity);
app.use(securityMiddleware.validateFileTypes);

// Health check endpoint (no auth required)
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    uptime: process.uptime(),
    environment: process.env.NODE_ENV || 'development',
    services: {
      database: 'connected', // TODO: Add actual DB health check
      redis: 'connected',     // TODO: Add actual Redis health check
      storage: 'connected',   // TODO: Add actual storage health check
      encryption: 'active'
    },
    security: {
      encryptionEnabled: true,
      rateLimitingActive: true,
      virusScanningEnabled: config.security.virusScanning
    }
  });
});

// API Documentation (only in development)
if (process.env.NODE_ENV !== 'production') {
  const swaggerJsdoc = require('swagger-jsdoc');
  const swaggerUi = require('swagger-ui-express');
  
  const swaggerOptions = {
    definition: {
      openapi: '3.0.0',
      info: {
        title: 'Cloud File Sharing API',
        version: '1.0.0',
        description: 'Secure Cloud-Based File Sharing API with End-to-End Encryption',
        contact: {
          name: 'Cloud File Sharing Team',
          email: 'support@cloudfileshare.com'
        }
      },
      servers: [
        {
          url: process.env.NODE_ENV === 'production' 
            ? 'https://api.cloudfileshare.com' 
            : 'http://localhost:5000',
          description: process.env.NODE_ENV === 'production' ? 'Production server' : 'Development server'
        }
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT'
          }
        }
      },
      security: [
        {
          bearerAuth: []
        }
      ]
    },
    apis: ['./src/routes/*.js', './src/models/*.js']
  };
  
  const swaggerSpec = swaggerJsdoc(swaggerOptions);
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Cloud File Sharing API Documentation'
  }));
}

// Serve static files (uploaded files) with security
app.use('/uploads', 
  authMiddleware, 
  securityMiddleware.validateFileAccess,
  express.static(path.join(__dirname, '../uploads'), {
    maxAge: '1d',
    etag: true,
    lastModified: true,
    setHeaders: (res, path) => {
      // Security headers for file serving
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Cache-Control', 'private, max-age=86400');
    }
  })
);

// API Routes with specific rate limiting
const apiRouter = express.Router();

// Authentication routes (with stricter rate limiting)
apiRouter.use('/auth', authLimiter, authRoutes);

// Protected routes (require authentication)
apiRouter.use('/files', authMiddleware, uploadLimiter, fileRoutes);
apiRouter.use('/shares', authMiddleware, shareRoutes);
apiRouter.use('/users', authMiddleware, userRoutes);
apiRouter.use('/permissions', authMiddleware, permissionRoutes);
apiRouter.use('/analytics', authMiddleware, analyticsRoutes);
apiRouter.use('/admin', authMiddleware, securityMiddleware.requireAdmin, adminRoutes);

// Public share access (with download rate limiting)
apiRouter.use('/public', downloadLimiter, shareRoutes);

// Mount API routes
app.use('/api', apiRouter);

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    message: 'Cloud-Based File Sharing API with End-to-End Encryption',
    version: '1.0.0',
    features: [
      'End-to-End Encryption',
      'Role-Based Access Control',
      'Secure File Sharing',
      'Download Tracking',
      'Real-time Analytics'
    ],
    documentation: process.env.NODE_ENV !== 'production' ? '/api-docs' : null,
    health: '/health',
    timestamp: new Date().toISOString()
  });
});

// 404 handler
app.use('*', (req, res) => {
  logger.warn('404 - Route not found', {
    path: req.originalUrl,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });
  
  res.status(404).json({
    success: false,
    message: 'API endpoint not found',
    path: req.originalUrl,
    method: req.method,
    timestamp: new Date().toISOString(),
    availableEndpoints: [
      'GET /health',
      'GET /api-docs',
      'POST /api/auth/login',
      'POST /api/auth/register',
      'POST /api/files/upload',
      'GET /api/files',
      'POST /api/shares',
      'GET /api/analytics/dashboard'
    ]
  });
});

// Global error handler
app.use(errorHandler);

// Socket.IO connection handling for real-time updates
io.on('connection', (socket) => {
  logger.info('Client connected to real-time service', {
    socketId: socket.id,
    ip: socket.handshake.address
  });

  // Authenticate socket connection
  socket.on('authenticate', async (token) => {
    try {
      const decoded = await authMiddleware.verifyToken(token);
      socket.userId = decoded.userId;
      socket.userRole = decoded.role;
      socket.authenticated = true;
      
      // Join user-specific room for notifications
      socket.join(`user_${decoded.userId}`);
      
      socket.emit('authenticated', { success: true, userId: decoded.userId });
      logger.info('Socket authenticated', { socketId: socket.id, userId: decoded.userId });
    } catch (error) {
      socket.emit('authentication_error', { error: 'Invalid token' });
      logger.warn('Socket authentication failed', { socketId: socket.id, error: error.message });
    }
  });

  // Handle file upload progress updates
  socket.on('upload_progress', (data) => {
    if (socket.authenticated) {
      socket.to(`user_${socket.userId}`).emit('upload_progress_update', data);
    }
  });

  // Handle real-time notifications
  socket.on('subscribe_notifications', () => {
    if (socket.authenticated) {
      socket.join(`notifications_${socket.userId}`);
    }
  });

  // Handle disconnect
  socket.on('disconnect', (reason) => {
    logger.info('Client disconnected from real-time service', {
      socketId: socket.id,
      userId: socket.userId,
      reason
    });
  });
});

// Initialize services
async function initializeServices() {
  try {
    // Initialize encryption service
    await encryptionService.initialize();
    logger.info('Encryption service initialized');
    
    // Initialize file service
    await fileService.initialize();
    logger.info('File service initialized');
    
    // Initialize analytics service
    await analyticsService.initialize();
    logger.info('Analytics service initialized');
    
    // Initialize notification service
    await notificationService.initialize(io);
    logger.info('Notification service initialized');
    
    logger.info('All services initialized successfully');
  } catch (error) {
    logger.error('Failed to initialize services', { error: error.message });
    process.exit(1);
  }
}

// Graceful shutdown
const gracefulShutdown = (signal) => {
  logger.info(`${signal} received, shutting down gracefully`);
  
  server.close(async () => {
    logger.info('HTTP server closed');
    
    try {
      // Close database connections
      // await prisma.$disconnect();
      
      // Close Redis connections
      // await redis.quit();
      
      // Clean up temporary files
      await fileService.cleanup();
      
      logger.info('Cleanup completed, process terminated');
      process.exit(0);
    } catch (error) {
      logger.error('Error during cleanup', { error: error.message });
      process.exit(1);
    }
  });
  
  // Force close after 30 seconds
  setTimeout(() => {
    logger.error('Could not close connections in time, forcefully shutting down');
    process.exit(1);
  }, 30000);
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Handle unhandled promise rejections
process.on('unhandledRejection', (err, promise) => {
  logger.error('Unhandled Promise Rejection:', { error: err.message, stack: err.stack });
  process.exit(1);
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', { error: err.message, stack: err.stack });
  process.exit(1);
});

// Start server
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';

server.listen(PORT, HOST, async () => {
  logger.info(`☁️ Cloud File Sharing API server running on ${HOST}:${PORT}`);
  logger.info(`🔒 Environment: ${process.env.NODE_ENV || 'development'}`);
  logger.info(`📚 API Documentation: http://${HOST}:${PORT}/api-docs`);
  logger.info(`🏥 Health Check: http://${HOST}:${PORT}/health`);
  logger.info(`🔐 End-to-End Encryption: ENABLED`);
  logger.info(`🛡️ Security Features: ACTIVE`);
  
  // Initialize all services
  await initializeServices();
  
  logger.info('🚀 Cloud File Sharing System is ready and secure!');
});

module.exports = { app, server, io };

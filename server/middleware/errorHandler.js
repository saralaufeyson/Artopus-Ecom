import logger from '../utils/logger.js';

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestedStatus = err.statusCode || err.status;
  const hasValidStatus = Number.isInteger(requestedStatus)
    && requestedStatus >= 400
    && requestedStatus < 600;
  const status = hasValidStatus ? requestedStatus : 500;
  const error = err instanceof Error ? err : new Error(String(err));
  const logLevel = status >= 500 ? 'error' : 'warn';

  logger[logLevel]('Unhandled request error', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    statusCode: status,
    error: {
      name: error.name,
      message: error.message,
      stack: error.stack,
      code: error.code,
    },
  });

  res.status(status).json({
    message: status >= 500 ? 'Server Error' : error.message || 'Request failed',
  });
}

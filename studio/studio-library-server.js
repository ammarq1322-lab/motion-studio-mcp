const { startMotionStudio } = require('./server');

const port = Number(process.env.MOTION_STUDIO_LIBRARY_PORT || 3114);
const server = startMotionStudio({ port, host: '127.0.0.1', library: true });
server.once('listening', () => console.log(`Motion Studio library at http://127.0.0.1:${server.address().port}/`));

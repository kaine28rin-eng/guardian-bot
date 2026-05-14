// ecosystem.config.js — PM2 process manager config

module.exports = {
  apps: [
    {
      name: 'guardian-bot',
      script: 'dist/index.js',
      instances: 1,                    // Telegraf long-polling = 1 instance
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      restart_delay: 3000,
      max_restarts: 10,
      env: {
        NODE_ENV: 'production',
      },
      error_file: './logs/pm2-error.log',
      out_file: './logs/pm2-out.log',
      log_file: './logs/pm2-combined.log',
      time: true,
    },
  ],
};

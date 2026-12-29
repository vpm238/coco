// app.json holds the settings. This only adds the folder when the web build is hosted in one.
module.exports = ({ config }) => ({ ...config, experiments: { ...config.experiments, baseUrl: process.env.APP_BASE_PATH || undefined } });

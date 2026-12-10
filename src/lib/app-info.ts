import packageMetadata from '../../package.json';
import releaseConfiguration from '../../release.config.json';

export const APP_INFO = Object.freeze({
  name: 'openorigin',
  version: packageMetadata.version,
  packageId: 'link.openorigin.app',
  repository: releaseConfiguration.repository,
  repositoryUrl: `https://github.com/${releaseConfiguration.repository}`,
});

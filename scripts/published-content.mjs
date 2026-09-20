/**
 * Published content inventory.
 *
 * What a publish has to serve is a single fact, but several places depend on it: the online check
 * that compares a live site against the working tree, the deployment configuration check that
 * validates the upload exclusion list, and the tests guarding both. Keeping the list here means
 * adding a file to the site is one edit instead of three, and a file can never be published by one
 * tool while another still believes it is not part of the site.
 *
 * Every entry is a top level name of the project root, because the deployment serves the project
 * root as the site root.
 */

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** Top level names of the project root that make up the published site. */
export const PUBLISHED_SOURCES = ['index.html', '404.html', 'src'];

/** Extensions that are compared file by file when a directory is walked. */
export const TRACKED_EXTENSIONS = ['.html', '.js', '.css'];

/**
 * List every file a publish has to serve.
 *
 * @param {string} projectRoot Absolute path of the project root.
 * @returns {Promise<string[]>} Absolute file paths, sorted.
 */
export async function listPublishedFiles(projectRoot) {
  const files = [];

  /**
   * Collect the tracked files of a directory tree.
   *
   * @param {string} directory Absolute directory path.
   * @returns {Promise<void>} Resolves when the tree was walked.
   */
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (TRACKED_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) files.push(full);
    }
  };

  for (const source of PUBLISHED_SOURCES) {
    const absolute = join(projectRoot, source);
    if (TRACKED_EXTENSIONS.some((extension) => absolute.endsWith(extension))) {
      files.push(absolute);
      continue;
    }
    await walk(absolute);
  }
  return files.sort();
}

/**
 * AFIE StoryStore
 *
 * Persistence layer for AnalysedStory objects.
 * Each story is stored as a JSON file: data/stories/{storyId}.json
 *
 * The storage backend is intentionally isolated here.
 * Swapping to a database later requires only modifying this file.
 *
 * Public API:
 *   saveStory(story)         — write/update a story
 *   loadStory(storyId)       — read one story by id
 *   loadAllStories()         — read all active stories
 *   deleteStory(storyId)     — remove a story (archive, not delete)
 *   getStoreStats()          — count / age summary
 */

import { readFile, writeFile, readdir, mkdir, rename } from 'fs/promises';
import { join, basename }  from 'path';
import { Logger }          from '../core/Logger.js';

const logger = new Logger('StoryStore');

const STORE_DIR   = process.env.AFIE_STORE_DIR || 'data/stories';
const ARCHIVE_DIR = 'data/stories/archive';

// Story TTL — stories older than this move to archive on next load
const STORY_TTL_DAYS = 14;

/**
 * Saves (creates or updates) a story.
 * @param {Object} story - AnalysedStory
 */
export async function saveStory(story) {
  await ensureDir(STORE_DIR);
  const filePath = join(STORE_DIR, `${story.id}.json`);
  await writeFile(filePath, JSON.stringify(story, null, 2), 'utf-8');
  logger.debug(`Saved story: ${story.slug} (${story.id})`);
}

/**
 * Loads one story by id. Returns null if not found.
 * @param {string} storyId
 */
export async function loadStory(storyId) {
  try {
    const filePath = join(STORE_DIR, `${storyId}.json`);
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Loads all active stories from the store.
 * Stories past TTL are moved to archive and excluded.
 * @returns {Promise<Object[]>}
 */
export async function loadAllStories() {
  await ensureDir(STORE_DIR);

  let files;
  try {
    files = await readdir(STORE_DIR);
  } catch {
    return [];
  }

  const jsonFiles = files.filter(f => f.endsWith('.json') && !f.startsWith('_'));
  const stories   = [];
  const cutoff    = Date.now() - STORY_TTL_DAYS * 86_400_000;

  for (const file of jsonFiles) {
    try {
      const raw   = await readFile(join(STORE_DIR, file), 'utf-8');
      const story = JSON.parse(raw);

      // Archive resolved/cancelled stories past TTL
      const updatedAt = new Date(story.updatedAt).getTime();
      const isExpired = updatedAt < cutoff &&
        ['resolved', 'cancelled'].includes(story.status);

      if (isExpired) {
        await archiveStory(story, file);
        continue;
      }

      stories.push(story);
    } catch (err) {
      logger.warn(`Could not parse story file "${file}": ${err.message}`);
    }
  }

  // Sort by most recently updated
  return stories.sort((a, b) =>
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

/**
 * Returns store statistics.
 */
export async function getStoreStats() {
  const stories = await loadAllStories();
  return {
    total:    stories.length,
    breaking: stories.filter(s => s.status === 'breaking').length,
    developing: stories.filter(s => s.status === 'developing').length,
    resolved: stories.filter(s => s.status === 'resolved').length,
    oldest:   stories.at(-1)?.updatedAt ?? null,
    newest:   stories[0]?.updatedAt ?? null,
  };
}

// ─── Internal ─────────────────────────────────────────────────────────────────

async function archiveStory(story, filename) {
  try {
    await ensureDir(ARCHIVE_DIR);
    await rename(
      join(STORE_DIR, filename),
      join(ARCHIVE_DIR, filename)
    );
    logger.debug(`Archived story: ${story.slug}`);
  } catch (err) {
    logger.warn(`Could not archive ${filename}: ${err.message}`);
  }
}

async function ensureDir(dir) {
  await mkdir(dir, { recursive: true });
}

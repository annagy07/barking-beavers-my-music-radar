import "server-only";
import type { Artist, PrismaClient } from "@prisma/client";
import { resolveArtistSpotifyId, suggestSimilarArtists } from "@/lib/spotify/searchArtists";
import { findOrCreateArtistFromSpotify } from "@/lib/spotify/importArtists";
import { createEventIfNew, emptyResult, getOrCreateSource, type SyncResult } from "./shared";

const SUGGESTIONS_PER_ARTIST = 3;

/** Powers Discovery Mode: for a followed artist (resolving a spotifyId
 * first if it doesn't have one yet — see resolveArtistSpotifyId), finds
 * similar artists via suggestSimilarArtists (Spotify's related-artists
 * endpoint, falling back to genre-filtered search — same logic onboarding's
 * "because you like X" row uses) and records each one as a "discovery"
 * MusicEvent plus the ArtistRelation edge generateRadar.ts already reads to
 * build the "You like X — …" reason text. Replaces the old approach of a
 * handful of hand-curated ArtistRelation rows, which only ever covered
 * three seeded artists and never grew.
 *
 * The discovery event prefers the related artist's own latest release —
 * already synced as a "release" MusicEvent by syncSpotifyContent, which
 * syncs related-but-unfollowed artists too (see relatedButUnfollowedArtists
 * in syncAll.ts) — over the generic "Worth checking out" placeholder, so a
 * Discovery pick reads as "here's their new thing" whenever one exists. A
 * target discovered for the first time today won't have one yet; it just
 * shows the generic placeholder until tomorrow's sync catches up, same as
 * everything else in this pipeline. */
export async function syncDiscoveryForArtist(
  db: PrismaClient,
  artist: Artist,
): Promise<SyncResult> {
  const result = emptyResult();
  const { spotifyId, genres } = await resolveArtistSpotifyId(db, artist);
  if (!spotifyId) return result;

  const suggestions = await suggestSimilarArtists(
    spotifyId,
    genres,
    new Set([artist.name.toLowerCase()]),
    SUGGESTIONS_PER_ARTIST,
  );
  if (suggestions.length === 0) return result;

  const source = await getOrCreateSource(db, { name: "Spotify", type: "spotify" });

  for (const hit of suggestions) {
    try {
      const target = await findOrCreateArtistFromSpotify(hit);
      if (target.id === artist.id) continue;

      await db.artistRelation.upsert({
        where: { fromArtistId_toArtistId: { fromArtistId: artist.id, toArtistId: target.id } },
        create: {
          fromArtistId: artist.id,
          toArtistId: target.id,
          reasonType: "spotify_related",
          note: "Similar artist on Spotify",
        },
        update: {},
      });

      const latestRelease = await db.musicEvent.findFirst({
        where: { artistId: target.id, type: "release" },
        orderBy: { publishedAt: "desc" },
      });

      const created = latestRelease
        ? await createEventIfNew(db, {
            type: "discovery",
            subtype: latestRelease.subtype ?? undefined,
            artistId: target.id,
            title: latestRelease.title,
            description: `New ${latestRelease.subtype ?? "release"} — similar to ${artist.name} on Spotify.`,
            publishedAt: latestRelease.publishedAt,
            imageUrl: latestRelease.imageUrl ?? undefined,
            sourceId: source.id,
            sourceUrl: latestRelease.sourceUrl ?? undefined,
            credibilityScore: source.credibilityScore,
            externalId: latestRelease.externalId ?? undefined,
          })
        : await createEventIfNew(db, {
            type: "discovery",
            artistId: target.id,
            title: "Worth checking out",
            description: `Similar to ${artist.name} on Spotify.`,
            publishedAt: new Date(),
            sourceId: source.id,
            credibilityScore: source.credibilityScore,
          });
      if (created) result.created++;
    } catch (err) {
      result.errors.push(`${artist.name} -> ${hit.name}: ${(err as Error).message}`);
    }
  }

  return result;
}

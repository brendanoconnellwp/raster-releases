// Works out update.json from the published releases. Removing a bad release takes it out of the feed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const parts = ( version ) => {
	const m = version.match( /^(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/ );
	// A finished version comes after its own release candidates.
	return m && [ m[ 1 ], m[ 2 ], m[ 3 ], m[ 4 ] ?? Infinity ].map( Number );
};
const newest = ( versions ) => versions.sort( ( a, b ) => {
	const [ x, y ] = [ parts( a ), parts( b ) ];
	const i = x.findIndex( ( n, k ) => n !== y[ k ] );
	return i < 0 ? 0 : y[ i ] - x[ i ];
} )[ 0 ];

/** The version number decides, not GitHub's pre-release tick box, which is easy to miss. */
export function pick( tags ) {
	const versions = tags.filter( ( tag ) => tag.startsWith( 'v' ) ).map( ( tag ) => tag.slice( 1 ) ).filter( parts );
	return { stable: newest( versions.filter( ( v ) => ! v.includes( '-' ) ) ), beta: newest( versions ) };
}

/** Reads a release's details after checking every download against its checksum. */
export function details( dir, version ) {
	const lines = readFileSync( join( dir, 'SHA256SUMS' ), 'utf8' ).trim().split( /\r?\n/ );
	for ( const name of [ 'raster.zip', 'raster-kit.zip' ] ) {
		const hash = createHash( 'sha256' ).update( readFileSync( join( dir, name ) ) ).digest( 'hex' );
		if ( ! lines.includes( `${ hash }  ${ name }` ) ) throw new Error( `${ version }: ${ name } does not match its checksum` );
	}
	const release = JSON.parse( readFileSync( join( dir, 'release.json' ), 'utf8' ) );
	if ( release.version !== version ) throw new Error( `The files for ${ version } say ${ release.version }` );
	return release;
}

if ( process.argv[ 1 ] && import.meta.url === pathToFileURL( process.argv[ 1 ] ).href ) {
	const gh = ( ...args ) => execFileSync( 'gh', args, { encoding: 'utf8' } );
	const tags = JSON.parse( gh( 'release', 'list', '--exclude-drafts', '--limit', '1000', '--json', 'tagName' ) ).map( ( r ) => r.tagName );
	const feed = {};
	for ( const [ channel, version ] of Object.entries( pick( tags ) ) ) {
		if ( ! version ) continue;
		const dir = mkdtempSync( join( tmpdir(), 'raster-' ) );
		gh( 'release', 'download', `v${ version }`, '--dir', dir );
		feed[ channel ] = details( dir, version );
	}
	writeFileSync( 'update.json', JSON.stringify( feed, null, 2 ) + '\n' );
	console.log( feed );
}

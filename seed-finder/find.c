// Seed finder: big flat plains around spawn (Minecraft 1.8 biome generation) via Cubiomes.
// Build:  see README.md.   Run:  ./find <minutes> [threads] [outfile] [coreMin=1.0]
#include "generator.h"
#include "finders.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <pthread.h>

#define MCV MC_1_8
typedef struct { int64_t seed; int sx, sz; double pct; int hasV, vx, vz; double vd; } Hit;

static Hit *hits; static int nhits, caphits;
static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER;
static volatile int stop_flag; static long long scanned, s96_ok, core_ok;
static double minWide = 0.60;
static double coreMin = 1.0;   // 1.0 = the spec (100% plains in 300x300); lower only for a clearly labelled fallback run  // record candidates >= 60%; final selection decides 70% vs 60%

static int isPlains(int b) { return b == plains || b == sunflower_plains; }
static int isWater(int b) { return b == ocean || b == deep_ocean || b == frozen_ocean || b == river || b == frozen_river; }
static int fdiv(int a, int b) { int q = a / b; return (a % b && ((a < 0) != (b < 0))) ? q - 1 : q; }

static uint64_t splitmix(uint64_t *s) {
    uint64_t z = (*s += 0x9E3779B97F4A7C15ULL);
    z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL; z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
    return z ^ (z >> 31);
}

// scan the square [cx-half, cx+half) x [cz-half, cz+half) at 16-block grid; returns plains fraction, sets *bad if water present
static double scanSquare(Generator *g, int *buf, int cx, int cz, int half, int needAll, int *bad) {
    Range r; r.scale = 16;
    r.x = fdiv(cx - half, 16); r.z = fdiv(cz - half, 16);
    r.sx = fdiv(cx + half - 1, 16) - r.x + 1; r.sz = fdiv(cz + half - 1, 16) - r.z + 1;
    r.y = 15; r.sy = 1;
    genBiomes(g, buf, r);
    int n = r.sx * r.sz, p = 0; *bad = 0;
    for (int i = 0; i < n; i++) {
        if (isPlains(buf[i])) p++;
        else if (needAll) { *bad = 1; return 0; }
        if (isWater(buf[i])) *bad = 1;
    }
    return (double)p / n;
}

static void *worker(void *arg) {
    uint64_t rs = (uint64_t)time(NULL) * 1000003ULL ^ ((uint64_t)(uintptr_t)arg * 0x1234567ULL);
    Generator g; setupGenerator(&g, MCV, 0);
    Range rc = {16, 0, 0, 64, 64, 15, 1};   // generous: layer generation needs scratch space beyond the output area
    int *buf = allocCache(&g, rc);
    while (!stop_flag) {
        int64_t seed = (int64_t)splitmix(&rs);
        applySeed(&g, DIM_OVERWORLD, (uint64_t)seed);
        Pos sp = estimateSpawn(&g, NULL);
        pthread_mutex_lock(&mu); scanned++; pthread_mutex_unlock(&mu);
        int bad;
        // core 300x300: must be 100% plains
        if (coreMin >= 1.0) {
            scanSquare(&g, buf, sp.x, sp.z, 48, 1, &bad);   // cheap early reject: 96x96 first
            if (bad) continue;
        }
        pthread_mutex_lock(&mu); s96_ok++; pthread_mutex_unlock(&mu);
        double cf = scanSquare(&g, buf, sp.x, sp.z, 150, coreMin >= 1.0, &bad);
        if (bad || cf < coreMin) continue;
        // a village-free fast reject passed; now the wide square
        double f = scanSquare(&g, buf, sp.x, sp.z, 350, 0, &bad);
        pthread_mutex_lock(&mu); core_ok++; pthread_mutex_unlock(&mu);
        if (bad || f < minWide) continue;
        Hit h = { seed, sp.x, sp.z, f * 100, 0, 0, 0, 1e9 };
        // villages: region size 32 chunks = 512 blocks
        for (int rx = fdiv(sp.x - 450, 512); rx <= fdiv(sp.x + 450, 512); rx++)
            for (int rz = fdiv(sp.z - 450, 512); rz <= fdiv(sp.z + 450, 512); rz++) {
                Pos p;
                if (!getStructurePos(Village, MCV, (uint64_t)seed, rx, rz, &p)) continue;
                double dx = p.x - sp.x, dz = p.z - sp.z, d = dx*dx + dz*dz;
                if (d > 400.0*400.0) continue;
                if (!isViableStructurePos(Village, &g, p.x, p.z, 0)) continue;
                if (d < h.vd * h.vd || !h.hasV) { h.hasV = 1; h.vx = p.x; h.vz = p.z; h.vd = __builtin_sqrt(d); }
            }
        pthread_mutex_lock(&mu);
        if (nhits == caphits) { caphits = caphits ? caphits * 2 : 256; hits = realloc(hits, caphits * sizeof(Hit)); }
        hits[nhits++] = h;
        pthread_mutex_unlock(&mu);
        fprintf(stderr, "HIT seed=%lld spawn=(%d,%d) plains=%.1f%% village=%s\n", (long long)seed, sp.x, sp.z, h.pct, h.hasV ? "yes" : "no");
    }
    free(buf);
    return NULL;
}

static int cmp(const void *a, const void *b) {
    const Hit *x = a, *y = b;
    if (x->hasV != y->hasV) return y->hasV - x->hasV;
    if (x->pct != y->pct) return x->pct < y->pct ? 1 : -1;
    return 0;
}

int main(int argc, char **argv) {
    double minutes = argc > 1 ? atof(argv[1]) : 1;
    int nt = argc > 2 ? atoi(argv[2]) : 4;
    const char *out = argc > 3 ? argv[3] : "results.txt";
    if (argc > 4) coreMin = atof(argv[4]);
    pthread_t th[64]; time_t t0 = time(NULL);
    for (long i = 0; i < nt; i++) pthread_create(&th[i], NULL, worker, (void *)(i + 1));
    while (difftime(time(NULL), t0) < minutes * 60) {
        sleep(5);
        if (nhits >= 60 && minutes > 0.5 && 0) break;
    }
    stop_flag = 1;
    for (int i = 0; i < nt; i++) pthread_join(th[i], NULL);
    double secs = difftime(time(NULL), t0);
    int n70 = 0; for (int i = 0; i < nhits; i++) if (hits[i].pct >= 70) n70++;
    double thr = n70 >= 10 ? 70 : 60;
    int m = 0; for (int i = 0; i < nhits; i++) if (hits[i].pct >= thr) hits[m++] = hits[i];
    nhits = m; qsort(hits, nhits, sizeof(Hit), cmp);
    FILE *f = fopen(out, "w");
    fprintf(f, "Minecraft 1.8 (Cubiomes MC_1_8), UNVERIFIED against Eaglercraft\n");
    fprintf(f, "search time %.0f s, %d threads, %lld seeds scanned, %lld passed 96x96 plains, %lld passed 300x300 core, %d qualified at >=%.0f%% wide plains%s\n",
        secs, nt, scanned, s96_ok, core_ok, nhits, thr, thr < 70 ? " (LOOSENED: fewer than 10 seeds reached 70%)" : "");
    fprintf(f, "rank seed spawn_x spawn_z plains_pct village_x village_z village_dist\n");
    for (int i = 0; i < nhits && i < 10; i++) {
        Hit *h = &hits[i];
        if (h->hasV) fprintf(f, "%d %lld %d %d %.1f %d %d %.0f\n", i+1, (long long)h->seed, h->sx, h->sz, h->pct, h->vx, h->vz, h->vd);
        else fprintf(f, "%d %lld %d %d %.1f none none none\n", i+1, (long long)h->seed, h->sx, h->sz, h->pct);
    }
    fclose(f);
    return 0;
}

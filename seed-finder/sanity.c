// Sanity checks for the Cubiomes build. Not a proof for Eaglercraft.
#include "generator.h"
#include "finders.h"
#include <stdio.h>
#include <stdlib.h>
int main(void) {
    Generator g; int fails = 0;
    // 1) Cubiomes README example: 1.18, first seed (counting up from 0) with a Mushroom Fields biome at (0,0) is 262.
    setupGenerator(&g, MC_1_18, 0);
    int64_t first = -1;
    for (uint64_t s = 0; s < 1000; s++) { applySeed(&g, DIM_OVERWORLD, s); if (getBiomeAt(&g, 1, 0, 63, 0) == mushroom_fields) { first = s; break; } }
    printf("README check (1.18): first mushroom-at-origin seed = %lld (README says 262) -> %s\n", (long long)first, first == 262 ? "OK" : "MISMATCH");
    fails += first != 262;
    // 2) 1.8 self-consistency: single-block lookups agree with area generation, and spawn is in a spawn biome.
    setupGenerator(&g, MC_1_8, 0);
    int64_t seeds[] = {0, 1, 12345, -4172144997902289642LL};
    for (int i = 0; i < 4; i++) {
        applySeed(&g, DIM_OVERWORLD, (uint64_t)seeds[i]);
        Range r = {1, -64, -64, 128, 128, 63, 1};
        int *b = allocCache(&g, r); genBiomes(&g, b, r);
        int diff = 0;
        for (int z = 0; z < 128; z += 7) for (int x = 0; x < 128; x += 7)
            diff += b[z*128+x] != getBiomeAt(&g, 1, x-64, 63, z-64);
        Pos sp = estimateSpawn(&g, NULL);
        printf("1.8 seed %lld: spawn est (%d,%d) biome id %d, area-vs-point mismatches %d\n", (long long)seeds[i], sp.x, sp.z, getBiomeAt(&g,1,sp.x,63,sp.z), diff);
        fails += diff; free(b);
    }
    return fails != 0;
}

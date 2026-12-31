/* Educational MIPS32 subset: no delay slots, exceptions, MMU or cache. */
#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <inttypes.h>

enum { TEXT_BASE = 0x1000, DATA_WORDS = 128 };
enum { ADDIU, ADDU, BNE, SW, LW, N_OPS };
static const char *const names[] = {"ADDIU", "ADDU", "BNE", "SW", "LW"};
typedef struct {
    uint32_t pc, r[32], data[DATA_WORDS];
    unsigned count[N_OPS], taken;
} CPU;

static uint32_t sext16(uint32_t word)
{
    uint32_t imm = word & 0xffffu;
    return (imm & 0x8000u) ? imm | 0xffff0000u : imm;
}

static void write_reg(CPU *cpu, unsigned index, uint32_t value)
{
    if (index != 0) cpu->r[index] = value;
}

/* Read current state, then commit one instruction.
 * False means unsupported encoding or invalid data address. */
static bool step(CPU *cpu, uint32_t word, unsigned *kind)
{
    unsigned op = word >> 26, rs = (word >> 21) & 31u;
    unsigned rt = (word >> 16) & 31u, rd = (word >> 11) & 31u;
    unsigned shamt = (word >> 6) & 31u, funct = word & 63u;
    uint32_t a = cpu->r[rs], b = cpu->r[rt], imm = sext16(word);
    uint32_t next = cpu->pc + 4u, addr = a + imm;
    bool taken = false;
    unsigned k;
    switch (op) {
    case 0:
        if (funct != 0x21 || shamt != 0) return false;
        write_reg(cpu, rd, a + b); k = ADDU; break;
    case 9:
        write_reg(cpu, rt, a + imm); k = ADDIU; break;
    case 5:
        taken = a != b;
        if (taken) next += imm << 2;
        k = BNE; break;
    case 0x23:
    case 0x2b:
        if ((addr & 3u) || addr / 4u >= DATA_WORDS) return false;
        if (op == 0x23) {
            write_reg(cpu, rt, cpu->data[addr / 4u]); k = LW;
        } else {
            cpu->data[addr / 4u] = b; k = SW;
        }
        break;
    default: return false;
    }
    cpu->pc = next;
    cpu->count[k]++;
    if (taken) cpu->taken++;
    *kind = k;
    return true;
}

static const uint32_t program[] = {
    0x24080003u, 0x24090000u, 0x01284821u, 0x2508ffffu,
    0x1500fffdu, 0xac090100u, 0x8c0a0100u
};
static unsigned total(const CPU *cpu)
{
    unsigned sum = 0;
    for (unsigned i = 0; i < N_OPS; i++) sum += cpu->count[i];
    return sum;
}

static bool run(CPU *cpu, bool trace)
{
    const uint32_t end = TEXT_BASE + (uint32_t)sizeof(program);
    for (unsigned budget = 0; budget < 100; budget++) {
        uint32_t pc = cpu->pc;
        if (pc == end) return true;
        if (pc < TEXT_BASE || pc >= end || (pc & 3u)) return false;
        uint32_t word = program[(pc - TEXT_BASE) / 4u];
        unsigned kind;
        if (!step(cpu, word, &kind)) return false;
        if (trace)
            printf("%04" PRIx32 " %08" PRIx32 " %-5s t0=%" PRIu32
                   " t1=%" PRIu32 " t2=%" PRIu32 " next=%04" PRIx32 "\n",
                   pc, word, names[kind], cpu->r[8], cpu->r[9],
                   cpu->r[10], cpu->pc);
    }
    return cpu->pc == end;
}

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAIL: %s\n", #x); return 1; } } while (0)

int main(void)
{
    CPU cpu = {.pc = TEXT_BASE};
    CHECK(run(&cpu, true));
    CHECK(cpu.r[0] == 0 && cpu.r[8] == 0 && cpu.r[9] == 6 && cpu.r[10] == 6);
    CHECK(cpu.data[0x100 / 4] == 6 && cpu.pc == 0x101c);
    CHECK(total(&cpu) == 13 && cpu.taken == 2);
    CHECK(cpu.count[ADDIU] == 5 && cpu.count[ADDU] == 3 &&
          cpu.count[BNE] == 3 && cpu.count[SW] == 1 && cpu.count[LW] == 1);

    CPU test = {.pc = TEXT_BASE};
    unsigned k;
    CHECK(step(&test, 0x24000001u, &k) && test.r[0] == 0); // zero write
    CHECK(step(&test, 0x2408ffffu, &k) && test.r[8] == UINT32_MAX); // -1
    CHECK(step(&test, 0x25080001u, &k) && test.r[8] == 0); // wrap
    CHECK(step(&test, 0x24097fffu, &k) && test.r[9] == 0x7fff); // +32767
    CHECK(step(&test, 0x240a8000u, &k) && test.r[10] == 0xffff8000u); // -32768
    uint32_t old_pc = test.pc;
    unsigned old_total = total(&test);
    CHECK(!step(&test, 0x8c080001u, &k)); // unaligned
    CHECK(!step(&test, 0xac080200u, &k)); // out of bounds
    CHECK(!step(&test, 0xffffffffu, &k)); // unsupported
    CHECK(test.pc == old_pc && total(&test) == old_total && test.r[8] == 0);
    CHECK(step(&test, 0x1500ffffu, &k) && test.pc == old_pc + 4); // not taken
    CHECK(step(&test, 0x1520ffffu, &k) && test.pc == old_pc + 4); // taken, self-loop
    puts("PASS: loop, instruction counts, zero, extension, wrap, branch, invalid access");
    return 0;
}

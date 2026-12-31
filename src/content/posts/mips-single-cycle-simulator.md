---
title: "C 언어로 구현하는 MIPS CPU Simulator"
description: "Fetch, Decode, Execute와 상태 갱신을 C로 구현하고 명령어 Trace 및 기대값 비교로 검증한다."
date: "2026-12-31"
topic: "embedded"
tags: ["C", "MIPS", "CPU Simulator", "Reference Model", "Silicon Validation"]
lang: ko
draft: false
---

MIPS 명령어 실행 규칙을 C로 구현하면 프로그램이 어떤 상태 변화를 만드는지 직접 관찰할 수 있다. 작은 Simulator를 만들고 명령어별 기대 상태를 계산하는 방식으로 기능 검증의 기초를 정리한다.

> ADDIU, ADDU, BNE, SW, LW 다섯 명령어만 지원하는 교육용 기능 모델이다. Delay Slot, 예외 처리, ELF 로더, Cache, MMU, 실제 회로 타이밍은 구현하지 않는다. 특정 제품의 설계나 사내 검증 코드가 아니다.

## 1. 하드웨어를 C 변수와 함수로 표현

| 하드웨어 | Simulator |
|---|---|
| Program Counter | uint32_t pc |
| Register File | uint32_t r[32] |
| Instruction Memory | 읽기 전용 Word 배열 |
| Data Memory | uint32_t data[128] |
| Decoder | Mask, Shift |
| ALU / Control | 연산자, switch |
| 명령어 완료 | step 함수에서 상태 갱신 |

```c
typedef struct {
    uint32_t pc, r[32], data[128];
    unsigned count[5], taken;
} CPU;
```

명령어와 데이터 영역은 분리된 학습용 Word 배열로 구현한다. 실제 바이너리의 바이트 순서 변환은 생략한다.

## 2. Fetch부터 상태 갱신까지

```c
uint32_t word = program[(cpu->pc - TEXT_BASE) / 4u];
unsigned op = word >> 26;
unsigned rs = (word >> 21) & 31u;
unsigned rt = (word >> 16) & 31u;
uint32_t a = cpu->r[rs];
uint32_t b = cpu->r[rt];
uint32_t imm = sext16(word);
uint32_t next = cpu->pc + 4u;
```

이 코드는 전체 소스 중 일부다. Fetch 전에 PC의 범위와 정렬을 확인하고, 디코딩된 연산에 따라 값을 갱신한다. 예를 들어 ADDIU의 결과는 다음과 같다.

```c
case 9:
    write_reg(cpu, rt, a + imm);
    k = ADDIU;
    break;
```

MIPS의 R0 쓰기를 막는 함수는 단순하다.

```c
static void write_reg(CPU *cpu, unsigned index, uint32_t value)
{
    if (index != 0) cpu->r[index] = value;
}
```

BNE에서는 두 레지스터의 내용이 다르면 다음 PC를 변경한다.

```c
case 5:
    taken = a != b;
    if (taken) next += imm << 2;
    k = BNE;
    break;
```

부호 확장 결과를 uint32_t 비트 패턴으로 유지한다. 따라서 음수 Offset의 이동과 32비트 주소 계산도 signed overflow나 음수 signed shift에 의존하지 않는다.

LW/SW에서 주소 정렬 및 범위를 검사한 뒤 메모리를 접근한다. 지원하지 않는 opcode 또는 잘못된 접근은 호스트 오류 상태로 반환한다. 이는 실제 MIPS 예외 처리 구현과는 다르다. 명령어가 정상 완료된 경우에만 PC와 통계를 갱신한다.

## 3. 명령어 단위 실행

아래 브라우저 예제는 앞 글의 기계어 7개를 실제로 디코딩하고 실행한다. 마지막으로 실행한 명령어, 다음 PC, 레지스터와 메모리, 실행 횟수를 같이 확인할 수 있다.

<iframe src="/interactive/mips-single-cycle.html" title="MIPS Single-cycle Simulator" width="100%" height="720" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이터를 별도 탭에서 열기](/interactive/mips-single-cycle.html)

브라우저 예제는 동일한 규칙을 JavaScript로 구현했다. C 실행 파일을 브라우저에서 직접 구동하는 방식은 아니다.

## 4. C 코드 실행 및 결과 비교

[전체 C 소스 파일](/interactive/mips-simulator.c)을 내려받아 컴파일한다.

```sh
cc -std=c11 -Wall -Wextra -Werror mips-simulator.c -o mips-sim
./mips-sim
```

테스트 자체는 별도 입력 파일 없이 내장된 명령어 배열을 실행한다. 최대 100개 명령어의 실행 제한을 두어 잘못된 분기로 프로그램이 종료되지 않는 경우도 구분할 수 있다.

다음은 로컬 C 실행에서 얻은 Trace 중 마지막 세 줄이다.

```text
1010 1500fffd BNE   t0=0 t1=6 t2=0 next=1014
1014 ac090100 SW    t0=0 t1=6 t2=0 next=1018
1018 8c0a0100 LW    t0=0 t1=6 t2=6 next=101c
PASS: loop, instruction counts, zero, extension, wrap, branch, invalid access
```

| 확인 대상 | 수작업 기대값 | C 실행 결과 |
|---|---|---|
| R8 | 0 | 0 |
| R9, R10 | 6, 6 | 6, 6 |
| Mem32[0x100] | 6 | 6 |
| 최종 PC | 0x101C | 0x101C |
| 실행 명령어 수 | 13 | 13 |
| Branch Taken | 2 | 2 |

C11 경고 검사 및 Undefined Behavior Sanitizer를 활성화해 실행했고, 내장 테스트를 통과했다. 지원하는 일부 명령어와 테스트 조건에 대한 결과이며 전체 ISA 적합성 검증을 의미하지 않는다.

## 5. Reference Model과 검증 방법

실제 하드웨어를 검증할 때도 동일 입력과 초기 상태를 기준으로 기대 결과와 관찰 결과를 비교하는 원리는 같다.

```text
                Test Input
                /        \
      Reference Model   DUT (검증 대상)
              |          |
        Expected State  Actual State
                \        /
                  Compare
```

예를 들어 R9=6이 정상인데 R10이 0이라면 최종 결과만 보지 않고 SW의 주소와 데이터, LW의 주소와 읽은 결과부터 구분한다. 테스트 프로그램 자체가 올바른지, 실제 상태를 비교한 시점이 같은지도 확인해야 한다.

| 확인 항목 | 관찰할 값 |
|---|---|
| 실행 경로 | PC, Machine Code, 분기 여부 |
| 연산 결과 | 입력 및 결과 레지스터 |
| 메모리 접근 | 유효 주소, 접근 폭, 읽은 값 |
| 실패 기록 | 입력 패턴, 첫 불일치 위치, 기대값과 실제값 |

실제 실리콘에서 내부 MUX 신호를 일반 디버거로 모두 관찰할 수 있는 것은 아니다. 지원되는 instruction trace, 레지스터 및 메모리 관측 범위에서 조사하고, 필요하면 RTL 시뮬레이션이나 에뮬레이션의 신호 관측과 연계한다. 단순 기능 모델만으로 타이밍·전력·메모리 일관성을 검증할 수도 없다.

## 6. 경계 조건을 테스트에 추가

정상 루프뿐 아니라 다음 항목을 소스의 자동 검사에 포함했다.

- R0 쓰기 무시
- Immediate -1, +32767, -32768의 부호 확장
- 32비트 ADDIU wraparound
- 분기 Taken / Not Taken
- 정렬 및 범위를 벗어난 데이터 주소
- 지원하지 않는 opcode와 실패 시 PC·통계 보존

최종 값이 맞아도 중간 실행이 잘못될 수 있으므로 명령어별 Trace와 최종 상태를 함께 남기는 것이 좋다. 모델 오류와 DUT 오류를 구별하려면 수작업 기대값, 경계 테스트, 필요할 경우 독립된 ISA 모델과의 비교가 필요하다.

## 정리

이 프로젝트는 Function-level Reference Model의 구조를 익히는 작은 예제다. ISA 실행 모델과 메모리 접근 및 상태 갱신을 분리하면 이후 Multi-cycle, Pipeline, Cache 모델로 확장할 때 기능 결과를 비교하는 기준으로 활용할 수 있다.

## 함께 읽기

- [MIPS Instruction Decoding과 비트 연산](/notes/mips-instruction-decoding/)
- [MIPS 명령어 실행과 CPU 상태 변화](/notes/mips-instruction-state/)
- [CPU 명령어 실행 결과와 하드웨어 디버깅](/notes/instruction-state-debugging/)
- [SoC IP 드라이버와 기능 검증](/notes/soc-ip-driver-and-validation/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573)
- [MIPS Technologies — MIPS32 Architecture for Programmers, Volume II-A (공개 사본)](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)

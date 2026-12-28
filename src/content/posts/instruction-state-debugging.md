---
title: "CPU 명령어 실행 결과와 하드웨어 디버깅"
description: "기대 상태 비교, 최초 불일치 추적, 예외와 내부 신호 관찰을 정리한다."
date: "2026-12-29"
topic: "debugging"
tags: ["CPU","Trace32","Reference Model","RTL","Debugging"]
lang: ko
draft: false
---

CPU 구조의 이론을 바탕으로 실행 결과가 다를 때 어떤 증거를 확인할지 정리한다. 예제는 공개 ISA 기반의 가상 상황이며 실제 장애 기록이나 실측 결과가 아니다.

## 1. 디버거에서 확인할 항목

TRACE32와 같이 명령어 단위 실행을 지원하는 디버거에서는 실행 전후의 PC, 레지스터, 메모리를 확인할 수 있다.

| 확인 항목 | 확인할 내용 |
|---|---|
| PC / 기계어 | 실행하려던 명령어가 맞는가? |
| 입력 레지스터 | 연산에 필요한 값이 맞는가? |
| 유효 주소 | Base와 Offset으로 계산한 주소가 맞는가? |
| 결과 레지스터 / 메모리 | 예상한 위치에 예상한 값이 기록됐는가? |

명령어 단위 디버깅은 보통 Fetch, Decode, ALU 내부 신호를 각각 멈추는 것이 아니라 명령어가 실행된 결과를 관찰하는 방식이다. 내부 하드웨어 동작을 분석하려면 지원되는 RTL 시뮬레이션이나 에뮬레이션 등의 관측 기능이 필요하다.

## 2. Reference Model과 관찰 상태 비교

시뮬레이터를 명세에 맞춰 독립적으로 구현하고 검증하면 결과 비교를 위한 기준 모델(Reference Model)로 활용할 수 있다. Single-cycle 모델의 PC 초기값, SP 초기값, 종료 조건은 실습에서 정한 실행 환경과 실제 ISA의 리셋 규칙을 구분해야 한다.

```text
         동일한 초기 조건 / 입력
                  │
         ┌────────┴─────────┐
         ▼                  ▼
   Reference Model      DUT (검증 대상)
         │                  │
      기대값 12          관찰값 5
         └────────┬─────────┘
                  ▼
               FAIL
```

기능 검증이 목적이라면 기준 모델에서 실제 하드웨어의 파이프라인이나 내부 클록을 그대로 재현할 필요는 없다. 양쪽의 결과는 명령어가 완료된 상태나 명세에서 정의한 관찰 시점을 기준으로 비교한다.

초기 X0=0x2000, 해당 주소의 32bit 값=7인 상황에서 `LDR W1, [X0]`, `ADD W2, W1, #5`, `STR W2, [X0, #4]`가 순서대로 실행된다고 가정한다.

## 3. 최초 불일치 지점 찾기

위 ARM 예제에서 최종 메모리 값이 12가 아닌 5라고 가정해 보자.

| 명령어 | 기대값 | 가상 관찰값 | 결과 |
|---|---|---|---|
| LDR | W1=7 | W1=7 | PASS |
| ADD | W2=12 | W2=5 | 최초 FAIL |
| STR | Mem32[0x2004]=12 | Mem32[0x2004]=5 | FAIL |

Load 결과는 정상이고 ADD 이후에 처음 차이가 발생했다. 따라서 먼저 ADD 명령어의 인코딩, 입력 레지스터, 실행 결과, 디버거가 관찰한 상태가 맞는지 확인한다. 이 사실만으로 ALU 하드웨어 결함이라고 단정할 수는 없다.

| 최초 불일치 지점 | 우선 확인할 대상 |
|---|---|
| LDR | 초기 데이터, 주소 계산, 접근 오류 |
| ADD | 기계어, 피연산자, 결과 레지스터 |
| STR | 저장 주소, 접근 폭, 캐시 및 다른 쓰기 주체 |
| 분기 | 조건값, 다음 PC, 예외 |

TRACE32 등에서 Instruction Step과 레지스터·메모리 값을 함께 확인하면 조사 범위를 좁힐 수 있다. 실제 장치에서 모든 내부 신호를 관찰할 수는 없으며, breakpoint나 single-step으로 타이밍 문제가 사라지는 경우에는 지원되는 Trace나 반복 가능한 테스트 워크로드를 이용한다.

### 검증용 입력 예시

- ADD/SUB: 0, 최댓값, overflow 경계
- Load/Store: 주소 경계, 접근 폭, 정렬 오류
- Branch: 분기하는 경우와 분기하지 않는 경우
- 연속 명령어: 앞 명령어의 결과를 다음 명령어가 올바르게 사용하는지

이때 기대 결과는 대상 ISA 및 설정에 맞춰 정의한다. 예외나 정의되지 않은 접근에 대해 무조건 하나의 결과를 기대하면 안 된다.

## 4. 내부 데이터 경로와 제어 신호

ADDU를 실행한 결과가 12가 아니라 5라면 먼저 디버거에서 입력 레지스터와 기계어, 결과 레지스터가 정상인지 확인한다.

그 이후 내부 신호를 볼 수 있는 RTL 시뮬레이션이나 에뮬레이션 환경이라면 다음과 같은 가설을 확인할 수 있다.

- ALU에 실제로 7과 5가 전달됐는가?
- MUX에서 올바른 입력을 선택했는가?
- ALUControl이 덧셈을 지정했는가?
- RegWrite와 결과 레지스터 번호가 맞는가?

TRACE32와 같은 명령어 단위 디버거에서 이러한 내부 신호까지 모두 확인할 수 있는 것은 아니다. 관찰 가능한 레지스터 상태로 범위를 좁힌 뒤, 지원되는 하드웨어 관측 환경에서 가설을 검증하는 방식이다.

## 5. 예외 및 접근 오류

드라이버나 펌웨어가 예외에 진입했다면 단순히 '코드가 깨졌다'고 판단하기 전에 어떤 명령어가 어떤 규칙을 위반했는지 확인해야 한다.

- Arm AArch64의 EL1 예외 분석에서는 ESR_EL1, ELR_EL1, 그리고 유효한 경우 FAR_EL1 등이 원인과 주소를 좁히는 데 유용하다.
- x86-64의 page fault(#PF)는 fault 정보와 CR2에 기록된 선형 주소를 확인하는 것이 대표적인 조사 출발점이다.
- 실제 예외 경로와 레지스터는 실행 상태 및 플랫폼에 맞는 명세를 확인한다.

이러한 아키텍처 정보는 잘못된 주소 매핑, 접근 권한, 정렬, 미지원 명령어 등 여러 원인 후보를 분리하는 근거가 된다.

## 6. RTL Simulation, Emulation, Post-silicon

| 환경 | 주된 관찰 대상 |
|---|---|
| RTL simulation | 신호·프로토콜 수준 동작, 기능적 결함 |
| Hardware emulation | 실제에 가까운 테스트 SW와 드라이버의 HW/SW 동작 |
| Post-silicon | 실제 칩과 보드에서의 기능, 타이밍, 전력·성능, 시스템 상호작용 |

실제 실리콘에서 실패하면 JTAG 디버거의 PC, 레지스터 덤프, Exception 정보, 지원되는 Trace, IP status 및 fault 기록을 활용해 가설별 증거를 수집한다. 예를 들어 TRACE32의 `List.Mix`로 실행 명령어를 확인하고 `Register.view`로 현재 코어의 상태를 확인할 수 있다. 실제 Trace 설정 및 관찰 가능 범위는 플랫폼에 따라 다르며, Breakpoint나 Single Step은 타이밍과 경합 조건을 바꿀 수 있다는 점에 유의한다.

## 함께 읽기

- [CPU 명령어 인코딩과 레지스터 상태 변화](/notes/architectural-state-and-instruction-encoding/)
- [CPU 명령어 실행 사이클과 Reference Model](/notes/instruction-execution-and-validation/)
- [CPU Datapath와 Control Unit](/notes/cpu-datapath-and-control-unit/)
- [Single-cycle CPU의 명령어 실행 구조](/notes/single-cycle-cpu-datapath/)

## 참고 자료

- [MIPS32 Architecture for Programmers, Volume II-A](https://pages.hmc.edu/harris/class/e155/11/MIPS32InstructionSet.pdf)
- [Arm — A64 other registers](https://support.arm.com/documentation/102374/0103/Registers-in-AArch64---other-registers)
- [Intel — Intel 64 and IA-32 Architectures Software Developer's Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html)
- [Lauterbach — Armv8 and Armv9 Debugger](https://www2.lauterbach.com/pdf/debugger_armv8v9.pdf)
- [Lauterbach — Trace Tutorial](https://www2.lauterbach.com/pdf/trace_tutorial.pdf)

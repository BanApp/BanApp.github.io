---
title: "ISA를 이해하면 프로세서가 보인다: ARM과 x86, 그리고 Silicon Validation"
description: "ARM과 x86의 ISA 차이부터 메모리 순서, MMIO, 예외와 Silicon Validation까지 실제 컴파일 예제로 이해한다."
date: "2026-12-26"
topic: "architecture"
tags: ["ISA", "ARM", "x86", "MMIO", "Validation"]
lang: ko
draft: false
---

> 본문은 공개 아키텍처 명세와 학습용 예제를 바탕으로 작성했다. 특정 회사의 칩, 내부 설계, 소프트웨어 또는 실제 검증 데이터를 다루지 않는다.

## ISA는 명령어 목록이 아니다

C/C++로 작성한 프로그램은 결국 프로세서가 이해할 수 있는 기계어로 변환된다. 이때 소프트웨어가 프로세서에 무엇을 요구할 수 있고, 프로세서가 그 요구에 대해 어떻게 동작해야 하는지를 정의하는 규약이 ISA(Instruction Set Architecture)다.

```text
C/C++ Source
     ↓ Compiler / Assembler / Linker
Machine Code (ARM, x86, ...)
     ↓ ISA: software-visible contract
Processor Microarchitecture
     ↓
Pipeline · Register File · ALU · Load/Store Unit · Cache
```

ISA는 명령어의 종류와 인코딩뿐 아니라 소프트웨어에서 관찰 가능한 레지스터, 명령어 실행 결과, 메모리 접근 규칙, 예외 및 권한 모델 등을 정의한다.

Microarchitecture는 그 규약을 실제 하드웨어로 구현하는 방법이다. 동일한 ISA를 지원하더라도 파이프라인 깊이, 실행 유닛 수, 캐시 구조, 분기 예측 방식에 따라 성능은 달라질 수 있다.

| 구분 | ISA | Microarchitecture |
| --- | --- | --- |
| 핵심 질문 | 어떤 동작을 보장하는가? | 그 동작을 어떻게 구현하는가? |
| 주요 요소 | 명령어, 레지스터, 메모리 모델, 예외 | 파이프라인, 캐시, 실행 유닛, 분기 예측 |
| 예시 | Armv8-A, Armv8-R, x86-64 | Cortex-A53, Cortex-R52, 개별 x86 코어 구현 |

ABI(Application Binary Interface) 역시 별도로 구분해야 한다. ISA가 기계어의 의미를 정의한다면, ABI는 함수 인자와 반환값 전달, 스택 정렬, 레지스터 보존 등 바이너리 수준의 소프트웨어 규약을 정의한다. 같은 ISA라도 OS나 ABI가 다르면 바이너리가 그대로 호환된다고 할 수 없다.


<iframe src="/interactive/architecture-lab.html?demo=cycle" title="명령어 실행 단계" width="100%" height="510" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=cycle)

## ARM: Load/Store 구조와 아키텍처 프로파일

ARM은 대표적인 RISC 계열 아키텍처다. 일반적인 정수 산술 명령은 레지스터에 있는 값을 연산하며, 메모리와 레지스터 사이의 데이터 이동은 별도의 load/store 명령으로 표현한다.

ARM은 하나의 ISA만을 의미하지 않는다. 대상 시스템의 요구사항에 따라 서로 다른 아키텍처 프로파일을 제공한다.

| 프로파일 | 주된 목적 | 대표 코어 | 메모리 관리의 대표 특징 |
| --- | --- | --- | --- |
| A (Application) | 범용 OS, 고성능 애플리케이션 | Cortex-A53 | MMU 기반 가상 메모리 |
| R (Real-time) | 실시간 처리와 높은 신뢰성 | Cortex-R52 | R52의 경우 MPU 기반 보호 |
| M (Microcontroller) | 소형 MCU, 저전력 제어 | Cortex-M4 | 구현에 따라 MPU 등 |

프로파일과 실행 상태도 구별해야 한다. AArch32는 32비트 실행 상태로 A32 및 T32 명령어 집합을 사용하는 계열이고, AArch64는 64비트 실행 상태로 A64 명령어 집합을 사용한다. A64와 A32 명령어는 32비트 인코딩을 사용하지만 T32는 16비트와 32비트 인코딩이 섞여 있다. 지원 여부는 프로파일 및 코어 구현에 따라 다르다.

Cortex-R52는 Armv8-R 기반 32비트 프로세서다. 반면 Armv8-A의 AArch64 환경에서는 X0~X30과 그 하위 32비트 W0~W30을 활용한다. R-profile 전체가 32비트 전용인 것은 아니다.

### C 코드는 어떤 명령어로 바뀌는가?

다음 학습용 함수를 Apple Clang 17로 크로스 컴파일했다. 사용한 세 타깃에서 unsigned int는 32비트다.

```c
unsigned int add_from_memory(const unsigned int *p, unsigned int b)
{
    return *p + b;
}
```

**AArch32 / Armv8-R**

```asm
ldr r0, [r0]     // p가 가리키는 32비트 값을 읽는다.
add r0, r0, r1   // b와 더한다.
bx  lr           // 호출자에게 돌아간다.
```

**AArch64 / A64**

```asm
ldr w8, [x0]     // 주소 x0에서 32비트 값 로드
add w0, w8, w1   // 32비트 덧셈 및 반환값 설정
ret
```

ARM에서는 `LDR`가 메모리에서 데이터를 읽고, `ADD`가 레지스터의 값을 더한다. 여기서 함수 인자와 결과가 특정 레지스터에 배치되는 이유는 각 타깃의 호출 규약 때문이다.

## x86: 가변 길이 명령어와 복합 피연산자

x86은 IA-32(32비트) 및 x86-64(64비트) 등으로 발전한 대표적인 CISC 계열 아키텍처다. x86-64의 범용 레지스터에는 RAX, RBX, RSP 등이 있으며, EAX는 RAX의 하위 32비트를 나타낸다. RIP는 명령어 포인터, RFLAGS는 상태 정보를 담는다.

동일한 C 함수를 x86-64 Linux 타깃으로 컴파일하면 다음과 같이 표현된다. Intel 문법을 사용했다.

```asm
mov eax, esi
add eax, dword ptr [rdi]
ret
```

ARM 예제와 달리 이 x86의 ADD 명령어는 메모리 피연산자를 직접 참조한다. 논리적으로 메모리 읽기와 덧셈을 하나의 ISA 명령어로 표현한 것이다.

다만 '명령어 하나'가 '한 클록에 끝난다'는 의미는 아니다. 현대 x86 구현에서는 복잡한 명령어를 내부의 보다 단순한 micro-operation으로 디코딩해 처리하는 방식이 흔하다. ARM 코어 역시 하나의 명령어를 내부에서 여러 단계로 처리할 수 있다.


<iframe src="/interactive/architecture-lab.html?demo=isa" title="ARM x86 비교 인터랙티브" width="100%" height="545" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=isa)

### ARM과 x86 비교

| 구분 | ARM AArch64 (A64) | x86-64 |
| --- | --- | --- |
| 대표 분류 | RISC | CISC |
| 명령어 길이 | 고정 32비트 | 가변, 최대 15바이트 |
| 범용 레지스터 | X0~X30 | RAX, RSP 등 16개 |
| 산술 명령의 메모리 접근 | 일반적으로 별도 load/store | 일부 산술 명령에서 직접 메모리 참조 |
| 특권 모델 | A-profile 예외 수준 EL0~EL3 | Ring 0~3, 일반적인 OS는 Ring 0/3 사용 |
| 메모리 순서 | 일반 메모리에 약한 순서 모델 | 일반 WB 메모리에 상대적으로 강한 순서 모델 |

명령어 길이와 레지스터 수의 차이는 디코딩, 코드 크기, 컴파일러 최적화에 영향을 미친다. 그러나 어느 ISA가 항상 더 빠르거나 전력 효율이 좋다고 단정할 수는 없다. 실제 성능은 해당 코어 구현과 메모리 시스템, 워크로드, 전력·클록 조건에 따라 달라진다.

## 드라이버 개발에서 중요한 ISA 지식

### 1. 메모리 모델과 동기화

멀티코어에서 소프트웨어의 코드 순서가 다른 코어에 관찰되는 순서와 반드시 같지는 않다. 일반적인 x86 WB(Write-Back) 메모리는 ARM 일반 공유 메모리보다 강한 순서 제약을 제공하지만, x86에도 store 이후 다른 주소의 load가 먼저 관찰될 수 있는 등 예외가 있다.

ARM의 대표적인 barrier는 다음과 같다.

| 명령어 | 의미 |
| --- | --- |
| DMB | 지정한 종류와 범위의 메모리 접근 순서를 제약 |
| DSB | 해당 접근 및 지정된 동기화 작업의 완료를 기다림 |
| ISB | 이후 명령어가 갱신된 실행 환경을 반영하도록 명령어 실행을 동기화 |

AArch64의 load-acquire/store-release와 x86의 atomic·fence 명령도 동기화에 활용된다. 이때 원자성, 메모리 순서, 캐시 일관성은 서로 다른 문제다. `volatile` 변수나 barrier 하나만으로 모든 종류의 공유 메모리·DMA 문제가 해결되는 것은 아니다.

OS 환경에서는 임의의 어셈블리 barrier를 추가하기 전에 해당 OS의 atomic API, lock, DMA API를 사용하는 것이 중요하다. 실제 barrier 범위와 캐시 유지보수는 플랫폼 계약을 따라야 한다.

### 2. 일반 메모리와 MMIO 구분

MMIO(Memory-Mapped I/O)는 장치의 레지스터를 주소 공간에 매핑해 CPU에서 접근하는 방식이다.

```text
CPU Load/Store
     ↓
SoC Interconnect
     ├── Normal memory (RAM)
     └── Device registers (MMIO)
```

일반 메모리 읽기와 달리 장치 레지스터의 읽기·쓰기는 상태 변경이나 다른 부작용을 발생시킬 수 있다. 접근 크기, 주소 정렬, 읽기/쓰기 권한, 메모리 속성과 ordering을 장치 명세에 맞춰야 한다.

예를 들어 시작 명령을 MMIO로 기록한 뒤 실제 장치에서 그 쓰기를 언제 관찰하는지는 interconnect와 장치의 동작에도 영향을 받는다. Linux 드라이버에서는 적절한 MMIO mapping과 readl()/writel() 계열 API, DMA 매핑 및 순서 보장 규칙을 사용한다. 일반 포인터 접근이나 임의의 캐시 flush로 이를 대체하면 안 된다.


<iframe src="/interactive/architecture-lab.html?demo=mmio" title="MMIO 장치 접근 인터랙티브" width="100%" height="510" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=mmio)

### 3. 예외와 특권 수준

드라이버나 펌웨어가 예외에 진입했다면 단순히 '코드가 깨졌다'고 판단하기 전에 어떤 명령어가 어떤 규칙을 위반했는지 확인해야 한다.

- Arm AArch64의 EL1 예외 분석에서는 ESR_EL1, ELR_EL1, 그리고 유효한 경우 FAR_EL1 등이 원인과 주소를 좁히는 데 유용하다.
- x86-64의 page fault(#PF)는 fault 정보와 CR2에 기록된 선형 주소를 확인하는 것이 대표적인 조사 출발점이다.
- 실제 예외 경로와 레지스터는 실행 상태 및 플랫폼에 맞는 명세를 확인한다.

이러한 아키텍처 정보는 잘못된 주소 매핑, 접근 권한, 정렬, 미지원 명령어 등 여러 원인 후보를 분리하는 근거가 된다.

## Silicon Validation 관점에서 ISA를 활용하기

ISA는 CPU 자체를 검증할 때 결과의 기준이 될 수 있다. SoC 전체를 검증할 때도 테스트 프로그램의 실행을 이해하고 장애 원인을 분리하는 도구가 된다. 단, 장치 레지스터나 가속기의 동작 계약은 별도의 IP 및 플랫폼 명세가 필요하다.

| 학습용 테스트 영역 | 확인할 사항 |
| --- | --- |
| 산술·비트 연산 | 경계값, wraparound, 상태 플래그 |
| Load/Store | 접근 크기, 정렬, 주소 경계, 데이터 일치 |
| 예외 및 권한 | 허용·금지 접근 및 예외 발생 조건 |
| 멀티코어 | atomicity, 허용되는 memory-ordering 결과 |
| 가속기 드라이버 | MMIO, DMA, interrupt, 완료 상태와 데이터 무결성 |
| 성능 | latency, throughput, cycle count, stall 및 병목 |

예를 들어 가상의 가속기에 테스트 데이터를 전달했는데 결과가 간헐적으로 틀린다고 가정하자. 처음부터 가속기 연산 유닛의 결함이라고 결론 내리는 것은 이르다. 입력 데이터가 제대로 전달되었는지, CPU와 장치가 올바른 주소를 사용하는지, 동기화와 버퍼 재사용 규칙이 맞는지, 마지막으로 연산 자체가 올바른지 분리해야 한다.

성능 검증에서도 instruction count와 cycle count를 구분한다. 적은 명령어가 반드시 더 적은 클록 또는 더 짧은 실행 시간을 의미하지 않는다. 동일한 입력과 환경에서 측정하고, PMU counter가 있다면 코어별 이벤트 정의와 측정 조건을 확인한다.

## 정리

ISA를 이해한다는 것은 단순히 어셈블리 문법을 외우는 것이 아니다. **소프트웨어가 하드웨어에 요구할 수 있는 동작과 하드웨어가 반드시 보장해야 하는 결과를 이해하는 것**이다.

ARM과 x86은 동일한 계산도 서로 다른 방식으로 표현한다. 이 차이를 이해하면 컴파일된 코드, 레지스터, 메모리, 예외를 연결해 분석할 수 있다. 저수준 드라이버와 SoC 검증에서는 정상 동작의 기준을 명세로 정의하고, 그 기준에서 벗어난 최초의 상태를 찾는 것이 핵심이다.

## 재현 환경

위 함수의 어셈블리 결과에서 라벨, 지시문 등은 생략했고 주석은 설명을 위해 추가했다. 타깃 실행이나 실제 칩 성능 측정은 수행하지 않았다. 컴파일러 버전과 옵션에 따라 다른 동치 코드가 생성될 수 있다.

```bash
clang --target=armv8r-none-eabi -O2 -S isa.c -o -
clang --target=aarch64-linux-gnu -O2 -S isa.c -o -
clang --target=x86_64-linux-gnu -O2 -S -masm=intel isa.c -o -
```

## 함께 읽기

- [명령어는 어떤 순서로 실행될까? 폰 노이만, 스택 머신, 데이터 플로우](/notes/execution-models-von-neumann-stack-dataflow/)

## References

- [Arm — Armv8-A Instruction Set Architecture](https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/Learn%20the%20Architecture/Armv8-A%20Instruction%20Set%20Architecture.pdf)
- [Arm — Cortex-R Processor Comparison Table](https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/Cortex-A%20R%20M%20datasheets/Arm%20Cortex-R%20Comparison%20Table.pdf)
- [Arm — Armv8 and Sequential Consistency](https://developer.arm.com/community/arm-community-blogs/b/tools-software-ides-blog/posts/armv8-sequential-consistency)
- [Intel — Intel 64 and IA-32 Architectures Software Developer's Manuals](https://www.intel.com/content/www/us/en/developer/articles/technical/intel-sdm.html)
- [Linux Kernel — Bus-Independent Device Accesses](https://docs.kernel.org/driver-api/device-io.html)
- [Linux Kernel — Dynamic DMA mapping Guide](https://docs.kernel.org/core-api/dma-api-howto.html)

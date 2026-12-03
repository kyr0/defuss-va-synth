cmake_minimum_required(VERSION 3.15)
project(gearmulatorWasmApi)

# Common WASM API source
set(WASM_API_COMMON
    ${CMAKE_CURRENT_SOURCE_DIR}/gearmulator_wasm_api.h
    ${CMAKE_CURRENT_SOURCE_DIR}/gearmulator_wasm_api.cpp
)

# Emscripten link flags for all WASM targets
set(GMR_WASM_LINK_FLAGS
    "-s WASM=1"
    "-s ALLOW_MEMORY_GROWTH=1"
    "-s INITIAL_MEMORY=67108864"
    "-s MAXIMUM_MEMORY=536870912"
    "-s MODULARIZE=1"
    "-s EXPORT_ES6=1"
    "-s STACK_SIZE=2097152"
    "-s ENVIRONMENT=web,worker,node"
    "-s NO_FILESYSTEM=0"
    "-s EXPORTED_FUNCTIONS=[\"_gmr_create\",\"_gmr_load_rom\",\"_gmr_destroy\",\"_gmr_process\",\"_gmr_send_note_on\",\"_gmr_send_note_off\",\"_gmr_send_cc\",\"_gmr_send_program_change\",\"_gmr_send_pitch_bend\",\"_gmr_send_sysex\",\"_gmr_get_param_count\",\"_gmr_get_param_value\",\"_gmr_set_param_value\",\"_gmr_get_preset_count\",\"_gmr_load_preset\",\"_gmr_is_valid\",\"_gmr_get_samplerate\",\"_malloc\",\"_free\"]"
    "-s EXPORTED_RUNTIME_METHODS=[\"cwrap\",\"HEAPU8\",\"HEAPF32\"]"
    "-O2"
    "-flto"
)

list(JOIN GMR_WASM_LINK_FLAGS " " GMR_WASM_LINK_FLAGS_STR)

# Helper function to create a WASM executable target
function(add_gmr_wasm_target TARGET_NAME SYNTH_DEFINE SYNTH_WASM_CPP EXTRA_LIBS)
    add_executable(${TARGET_NAME}
        ${WASM_API_COMMON}
        ${CMAKE_CURRENT_SOURCE_DIR}/${SYNTH_WASM_CPP}
    )
    target_compile_definitions(${TARGET_NAME} PRIVATE ${SYNTH_DEFINE} SYNTHLIB_DEMO_MODE=0)
    target_include_directories(${TARGET_NAME} PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}
        ${CMAKE_CURRENT_SOURCE_DIR}/..
    )
    target_link_libraries(${TARGET_NAME} PRIVATE ${EXTRA_LIBS})
    set_target_properties(${TARGET_NAME} PROPERTIES
        SUFFIX ".js"
        LINK_FLAGS "${GMR_WASM_LINK_FLAGS_STR} -s EXPORT_NAME='create_${TARGET_NAME}'"
    )
endfunction()

# ---- Osirus (Virus A/B/C) ----
if(${CMAKE_PROJECT_NAME}_SYNTH_OSIRUS OR TRUE)
    add_gmr_wasm_target(osirus_engine GMR_BUILD_OSIRUS osirus_wasm.cpp
        "virusLib;synthLib;hardwareLib;68kEmu;dsp56kEmu;dsp56kBase;asmjit;resample;baseLib")
endif()

# ---- JE8086 (JP-8000) ----
if(${CMAKE_PROJECT_NAME}_SYNTH_JE8086 OR TRUE)
    add_gmr_wasm_target(je8086_engine GMR_BUILD_JE8086 je8086_wasm.cpp
        "jeLib;synthLib;hardwareLib;68kEmu;dsp56kEmu;dsp56kBase;asmjit;resample;baseLib")
endif()


# Generated ESP functions are installed into the same Wasm table as the parent device.
target_sources(je8086_engine PRIVATE ../ronaldo/esp/esp-wasm-bridge.cpp)
target_link_options(je8086_engine PRIVATE -sALLOW_TABLE_GROWTH=1)

set_property(TARGET osirus_engine APPEND_STRING PROPERTY LINK_FLAGS
  " -sALLOW_TABLE_GROWTH=1 -sEXPORT_ES6=1 --js-library \"${CMAKE_CURRENT_SOURCE_DIR}/virus-jit.js\"" )
set_property(TARGET osirus_engine APPEND PROPERTY LINK_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/virus-jit.js")

cmake_minimum_required(VERSION 3.15)
# Builds only the Osirus (Virus B) and JE-8086 (JP-8000) Wasm engines from the vendored subset.
project(gearmulator VERSION 2.2.2)
include(base.cmake)
add_subdirectory(source)

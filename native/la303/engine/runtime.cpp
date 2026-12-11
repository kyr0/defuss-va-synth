// SPDX-License-Identifier: AGPL-3.0-only
#include <__config>

// The browser has no stderr. libc++ uses this handler only for failed allocation or
// invalid internal operations in a build with exceptions disabled.
_LIBCPP_BEGIN_NAMESPACE_STD
[[noreturn]] void __libcpp_verbose_abort(const char *, ...) { __builtin_trap(); }
_LIBCPP_END_NAMESPACE_STD

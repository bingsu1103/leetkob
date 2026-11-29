#include "gcc-plugin.h"
#include "plugin-version.h"
#include "cp/cp-tree.h"
#include "c-family/c-pragma.h"
#include "cgraph.h"
#include "stringpool.h"
#include "attribs.h"
#include "langhooks.h"
#include "tree-iterator.h"

#include <cstdio>
#include <cstring>
#include <string>
#include <unordered_set>

int plugin_is_GPL_compatible;

namespace {
int source_line(location_t location) {
    if (location == UNKNOWN_LOCATION) return 0;
    auto resolved = linemap_resolve_location(line_table, location, LRK_MACRO_EXPANSION_POINT, nullptr);
    auto source = expand_location(resolved);
    return source.file && std::strcmp(source.file, "main.cpp") == 0 ? source.line : 0;
}

std::string qualified_name(tree declaration) {
    std::string result;
    for (tree scope = declaration; scope && scope != global_namespace && TREE_CODE(scope) != TRANSLATION_UNIT_DECL;) {
        tree named = TYPE_P(scope) ? TYPE_NAME(scope) : scope;
        if (!named || !DECL_P(named) || !DECL_NAME(named)) break;
        if (!(TREE_CODE(named) == NAMESPACE_DECL && DECL_NAMESPACE_INLINE_P(named))) {
            const char* part = IDENTIFIER_POINTER(DECL_NAME(named));
            result = result.empty() ? part : part + ("::" + result);
        }
        scope = DECL_CONTEXT(named);
    }
    return result;
}

void emit(int line, const char* kind, const std::string& name, bool library = false) {
    if (line > 0 && !name.empty()) {
        std::printf("%s\t%d\t%d\t%s\n", kind, line, library, name.c_str());
    }
}

void emit_declaration(int line, const char* kind, tree decl) {
    if (line > 0 && decl && DECL_P(decl)) {
        emit(line, kind, qualified_name(decl), in_system_header_at(DECL_SOURCE_LOCATION(decl)));
    }
}

void inspect_type(tree type, int line) {
    if (!type || !TYPE_P(type) || line == 0) return;
    switch (TREE_CODE(type)) {
    case POINTER_TYPE:
    case REFERENCE_TYPE:
    case ARRAY_TYPE:
        inspect_type(TREE_TYPE(type), line);
        return;
    case FUNCTION_TYPE:
    case METHOD_TYPE:
        inspect_type(TREE_TYPE(type), line);
        for (tree arg = TYPE_ARG_TYPES(type); arg; arg = TREE_CHAIN(arg)) {
            inspect_type(TREE_VALUE(arg), line);
        }
        return;
    case RECORD_TYPE:
    case UNION_TYPE:
        break;
    default:
        return;
    }

    emit_declaration(line, "type", TYPE_NAME(type));
    auto main_type = TYPE_MAIN_VARIANT(type);
    if (main_type != type) emit_declaration(line, "type", TYPE_NAME(main_type));
    if (!CLASS_TYPE_P(main_type) || !CLASSTYPE_TEMPLATE_INFO(main_type)) return;

    emit_declaration(line, "type", CLASSTYPE_TI_TEMPLATE(main_type));
    tree args = INNERMOST_TEMPLATE_ARGS(CLASSTYPE_TI_ARGS(main_type));
    if (args && TREE_CODE(args) == TREE_VEC) {
        for (int i = 0; i < TREE_VEC_LENGTH(args); ++i) {
            inspect_type(TREE_VEC_ELT(args, i), line);
        }
    }
}

tree referenced_function(tree value) {
    if (!value) return nullptr;
    STRIP_NOPS(value);
    if (TREE_CODE(value) == ADDR_EXPR) value = TREE_OPERAND(value, 0);
    return TREE_CODE(value) == FUNCTION_DECL ? value : nullptr;
}

tree emit_addresses(tree* node, int*, void* data) {
    if (TREE_CODE(*node) == ADDR_EXPR) {
        emit_declaration(*static_cast<int*>(data), "address", referenced_function(*node));
    }
    return nullptr;
}

// Assembler names and symbol aliases can bind a declaration to a banned function.
void inspect_symbol(tree decl, int line) {
    if (TREE_CODE(decl) != FUNCTION_DECL && TREE_CODE(decl) != VAR_DECL) return;
    const tree attributes = DECL_ATTRIBUTES(decl);
    const bool renamed = HAS_DECL_ASSEMBLER_NAME_P(decl) && DECL_ASSEMBLER_NAME_SET_P(decl) &&
        IDENTIFIER_POINTER(DECL_ASSEMBLER_NAME(decl))[0] == '*';
    const bool aliased = lookup_attribute("alias", attributes) ||
        lookup_attribute("weakref", attributes) || lookup_attribute("ifunc", attributes);
    const bool mangled = DECL_NAME(decl) && DECL_LANG_SPECIFIC(decl) && DECL_EXTERN_C_P(decl) &&
        std::strncmp(IDENTIFIER_POINTER(DECL_NAME(decl)), "_Z", 2) == 0;
    if (renamed || aliased || mangled) emit(line, "opaque", "symbol");
}

void inspect_declaration(tree decl, bool live_initializer = true) {
    if (!decl || !DECL_P(decl) || DECL_ARTIFICIAL(decl)) return;
    const int line = source_line(DECL_SOURCE_LOCATION(decl));
    if (line == 0) return;
    int address_line = line;
    inspect_symbol(decl, line);
    inspect_type(TREE_TYPE(decl), line);
    if (TREE_CODE(decl) == VAR_DECL) {
        if (live_initializer && DECL_INITIAL(decl) && DECL_INITIAL(decl) != error_mark_node) {
            cp_walk_tree_without_duplicates(&DECL_INITIAL(decl), emit_addresses, &address_line);
        }
        emit_declaration(line, "reference", referenced_function(DECL_INITIAL(decl)));
    }
}

struct FunctionScan {
    tree function;
    bool genericized;
    std::unordered_set<tree> possibly_written;
    std::unordered_set<tree> overwritten;
};

tree record_pointer_writes(tree* node, int*, void* data) {
    tree expr = *node;
    if (TREE_CODE(expr) == MODIFY_EXPR || TREE_CODE(expr) == ADDR_EXPR) {
        tree target = TREE_OPERAND(expr, 0);
        while (TREE_CODE(target) == VIEW_CONVERT_EXPR) target = TREE_OPERAND(target, 0);
        STRIP_NOPS(target);
        if (TREE_CODE(target) == VAR_DECL) {
            static_cast<FunctionScan*>(data)->possibly_written.insert(target);
        }
    }
    return nullptr;
}

tree peel_statement(tree statement) {
    while (statement && (TREE_CODE(statement) == EXPR_STMT || TREE_CODE(statement) == CLEANUP_POINT_EXPR ||
                         TREE_CODE(statement) == CONVERT_EXPR || TREE_CODE(statement) == NOP_EXPR ||
                         TREE_CODE(statement) == NON_LVALUE_EXPR)) {
        statement = TREE_OPERAND(statement, 0);
    }
    return statement;
}

// An initializer is dead only if the very next statement stores another function.
tree record_overwritten(tree* node, int*, void* data) {
    if (TREE_CODE(*node) != STATEMENT_LIST) return nullptr;
    tree declared = nullptr;
    for (auto i = tsi_start(*node); !tsi_end_p(i); tsi_next(&i)) {
        tree statement = peel_statement(tsi_stmt(i));
        if (!statement || TREE_CODE(statement) == DEBUG_BEGIN_STMT) continue;
        if (declared && TREE_CODE(statement) == MODIFY_EXPR &&
            tree_strip_any_location_wrapper(TREE_OPERAND(statement, 0)) == declared && referenced_function(TREE_OPERAND(statement, 1))) {
            auto& overwritten = static_cast<FunctionScan*>(data)->overwritten;
            overwritten.insert(declared);
            tree initializer = DECL_INITIAL(declared);
            if (initializer) STRIP_NOPS(initializer);
            if (initializer) overwritten.insert(initializer);
        }
        declared = TREE_CODE(statement) == DECL_EXPR ? DECL_EXPR_DECL(statement) : nullptr;
    }
    return nullptr;
}

tree scan_node(tree* node, int*, void* data) {
    const auto& context = *static_cast<FunctionScan*>(data);
    tree expr = *node;
    if (DECL_P(expr)) return nullptr;
    const int line = source_line(EXPR_LOCATION(expr));
    switch (TREE_CODE(expr)) {
    case CALL_EXPR: {
        tree called = get_callee_fndecl(expr);
        if (!called) {
            tree operand = CALL_EXPR_FN(expr);
            STRIP_NOPS(operand);
            if (TREE_CODE(operand) == VAR_DECL &&
                (TREE_READONLY(operand) ||
                 (DECL_CONTEXT(operand) == context.function && !TREE_STATIC(operand) &&
                  !TREE_ADDRESSABLE(operand) && !context.possibly_written.count(operand)))) {
                called = referenced_function(DECL_INITIAL(operand));
            }
        }
        emit_declaration(line, "call", called);
        break;
    }
    case AGGR_INIT_EXPR: {
        const auto slot = AGGR_INIT_EXPR_SLOT(expr);
        const int call_line = line ? line : (slot && DECL_P(slot) ? source_line(DECL_SOURCE_LOCATION(slot)) : 0);
        emit_declaration(call_line, "call", referenced_function(AGGR_INIT_EXPR_FN(expr)));
        break;
    }
    case ADDR_EXPR:
        emit_declaration(line, "reference", referenced_function(expr));
        if (!context.overwritten.count(expr)) {
            emit_declaration(line ? line : source_line(DECL_SOURCE_LOCATION(context.function)),
                             "address", referenced_function(expr));
        }
        break;
    case ASM_EXPR:
        emit(line ? line : source_line(DECL_SOURCE_LOCATION(context.function)), "opaque", "asm");
        break;
    case FOR_STMT:
    case RANGE_FOR_STMT:
        emit(line, "statement", "for");
        break;
    case WHILE_STMT:
        emit(line, "statement", "while");
        break;
    case DO_STMT:
        emit(line, "statement", "do");
        break;
    case GOTO_EXPR: {
        // The front end can already have inserted anonymous labels for loops.
        const tree target = GOTO_DESTINATION(expr);
        if (!context.genericized && target &&
            (TREE_CODE(target) != LABEL_DECL || DECL_NAME(target))) {
            emit(line, "statement", "goto");
        }
        break;
    }
    case DECL_EXPR:
        inspect_declaration(DECL_EXPR_DECL(expr), !context.overwritten.count(DECL_EXPR_DECL(expr)));
        break;
    default:
        break;
    }
    if (EXPR_P(expr) && TREE_CODE(expr) != DECL_EXPR) inspect_type(TREE_TYPE(expr), line);
    return nullptr;
}

void finish_declaration(void* data, void*) {
    auto decl = static_cast<tree>(data);
    // The function scan decides whether an automatic variable's initializer is used.
    const bool automatic = VAR_P(decl) && DECL_FUNCTION_SCOPE_P(decl) && !TREE_STATIC(decl);
    inspect_declaration(decl, !automatic);
}

void scan_function(void* data, void* genericized) {
    auto function = static_cast<tree>(data);
    if (source_line(DECL_SOURCE_LOCATION(function)) == 0) return;
    for (tree param = DECL_ARGUMENTS(function); param; param = DECL_CHAIN(param)) {
        inspect_declaration(param);
    }
    tree body = DECL_SAVED_TREE(function);
    if (!body) return;
    FunctionScan context{function, genericized != nullptr, {}, {}};
    cp_walk_tree_without_duplicates(&body, record_overwritten, &context);
    cp_walk_tree_without_duplicates(&body, record_pointer_writes, &context);
    cp_walk_tree_without_duplicates(&body, scan_node, &context);
}

decltype(cpp_callbacks::include) prior_include;
std::unordered_set<int> included_from_source;

void scan_include(cpp_reader* reader, location_t loc, const unsigned char* directive,
                  const char* header, int angled, const cpp_token** tokens) {
    const int line = source_line(loc);
    if (line) {
        included_from_source.insert(line);
        emit(line, "header", "<" + std::string(header) + ">");
    }
    if (prior_include) prior_include(reader, loc, directive, header, angled, tokens);
}

void verify_source_locations(void*, void*) {
    bool started_source = false;
    for (unsigned i = 0; i < LINEMAPS_ORDINARY_USED(line_table); ++i) {
        const auto* map = LINEMAPS_ORDINARY_MAP_AT(line_table, i);
        if (map->reason == LC_ENTER) {
            const int directive = source_line(map->included_from);
            if (directive && !included_from_source.count(directive)) {
                std::puts("invalid-source-map");
                return;
            }
        }
        if (map->included_from != 0) continue;
        if (map->reason == LC_RENAME_VERBATIM || (map->reason == LC_RENAME && started_source)) {
            std::puts("invalid-source-map");
            return;
        }
        // The compiler renames the initial main-file map after processing built-ins.
        if (map->reason == LC_RENAME && std::strcmp(map->to_file, "main.cpp") == 0) {
            started_source = true;
        }
    }
}

decltype(lang_hooks.parse_file) parse_source;

// The symbol table drops its assembly nodes before PLUGIN_FINISH_UNIT.
void parse_and_inspect_assembly() {
    parse_source();
    for (auto* node = symtab->first_asm_symbol(); node; node = node->next) {
        // <iostream> carries this one directive.
        const std::string text(TREE_STRING_POINTER(node->asm_str));
        if (text != ".globl _ZSt21ios_base_library_initv") emit(1, "opaque", "asm");
    }
}

void start_unit(void*, void*) {
    auto* callbacks = cpp_get_callbacks(parse_in);
    prior_include = callbacks->include;
    callbacks->include = scan_include;
}
} // namespace

int plugin_init(plugin_name_args* args, plugin_gcc_version* version) {
    if (!plugin_default_version_check(version, &gcc_version)) return 1;
    register_callback(args->base_name, PLUGIN_START_UNIT, start_unit, nullptr);
    register_callback(args->base_name, PLUGIN_FINISH, verify_source_locations, nullptr);
    parse_source = lang_hooks.parse_file;
    lang_hooks.parse_file = parse_and_inspect_assembly;
    register_callback(args->base_name, PLUGIN_FINISH_DECL, finish_declaration, nullptr);
    register_callback(args->base_name, PLUGIN_FINISH_PARSE_FUNCTION, scan_function, nullptr);
    static int genericized;
    register_callback(args->base_name, PLUGIN_PRE_GENERICIZE, scan_function, &genericized);
    return 0;
}

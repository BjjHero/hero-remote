package com.miremote.app.remote

import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

// Android TV uses length-delimited Protobuf messages on both TLS ports.
internal class ProtoFrames(
    private val input: InputStream,
    private val output: OutputStream,
    private val writeWithinDeadline: (() -> Unit) -> Unit = { it() },
) {
    fun read(): ProtoFields {
        val length = input.readVarint()
        if (length !in 1..MAX_FRAME.toLong()) throw IOException("Invalid Protobuf frame length")
        return ProtoFields(input.readExactly(length.toInt()))
    }

    @Synchronized
    fun write(message: ByteArray) {
        require(message.size in 1..MAX_FRAME)
        writeWithinDeadline {
            output.writeVarint(message.size.toLong())
            output.write(message)
            output.flush()
        }
    }

    private companion object {
        const val MAX_FRAME = 64 * 1024
    }
}

internal class ProtoFields(message: ByteArray) {
    private val integers = mutableMapOf<Int, Long>()
    private val messages = mutableMapOf<Int, ByteArray>()

    init {
        val input = message.inputStream()
        while (input.available() > 0) {
            val tag = input.readVarint()
            if (tag !in 8..0xffff_ffffL) throw IOException("Invalid Protobuf field tag")
            val field = (tag ushr 3).toInt()
            when ((tag and 7).toInt()) {
                0 -> integers[field] = input.readVarint()
                1 -> input.readExactly(8)
                2 -> {
                    val length = input.readVarint()
                    if (length !in 0..input.available().toLong()) throw IOException("Invalid field length")
                    messages[field] = input.readExactly(length.toInt())
                }
                5 -> input.readExactly(4)
                else -> throw IOException("Unsupported Protobuf wire type")
            }
        }
    }

    fun integer(field: Int): Long? = integers[field]
    fun bytes(field: Int): ByteArray? = messages[field]
}

internal fun proto(build: ProtoWriter.() -> Unit): ByteArray =
    ProtoWriter().apply(build).toByteArray()

internal class ProtoWriter : ByteArrayOutputStream() {
    fun integer(field: Int, value: Long) {
        writeVarint(field.toLong() shl 3)
        writeVarint(value)
    }

    fun bytes(field: Int, value: ByteArray) {
        writeVarint((field.toLong() shl 3) or 2)
        writeVarint(value.size.toLong())
        write(value)
    }

    fun string(field: Int, value: String) = bytes(field, value.toByteArray(Charsets.UTF_8))
}

private fun InputStream.readVarint(): Long {
    var value = 0L
    for (shift in 0..63 step 7) {
        val next = read()
        if (next < 0) throw EOFException("Incomplete Protobuf message")
        if (shift == 63 && next > 1) throw IOException("Invalid Protobuf varint")
        value = value or ((next and 0x7f).toLong() shl shift)
        if (next < 0x80) return value
    }
    throw IOException("Invalid Protobuf varint")
}

private fun OutputStream.writeVarint(value: Long) {
    var bits = value
    while (bits ushr 7 != 0L) {
        write((bits.toInt() and 0x7f) or 0x80)
        bits = bits ushr 7
    }
    write(bits.toInt())
}

private fun InputStream.readExactly(length: Int): ByteArray {
    val bytes = ByteArray(length)
    var offset = 0
    while (offset < length) {
        val count = read(bytes, offset, length - offset)
        if (count < 0) throw EOFException("Incomplete Protobuf message")
        offset += count
    }
    return bytes
}

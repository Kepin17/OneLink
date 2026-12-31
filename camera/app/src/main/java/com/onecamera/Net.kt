package com.onecamera

import android.content.Context
import org.tensorflow.lite.Interpreter
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.FileChannel

interface Model : Net, AutoCloseable

/** Satu model TensorFlow Lite dari assets. Semuanya dihitung di HP, tidak ada yang dikirim ke mana pun. */
class Lite(context: Context, name: String) : Model {
  private val run: Interpreter
  private val into: ByteBuffer
  private val outs: List<ByteBuffer>
  init {
    val a = context.assets; val file = "$name.tflite"
    val model: ByteBuffer = runCatching<ByteBuffer> { a.openFd(file).use { d -> FileInputStream(d.fileDescriptor).use { it.channel.map(FileChannel.MapMode.READ_ONLY, d.startOffset, d.declaredLength) } } }
      .getOrElse { a.open(file).use { it.readBytes() }.let { b -> ByteBuffer.allocateDirect(b.size).order(ByteOrder.nativeOrder()).put(b).also { it.rewind() } } }
    run = Interpreter(model, Interpreter.Options().setNumThreads(4))
    fun room(bytes: Int) = ByteBuffer.allocateDirect(bytes).order(ByteOrder.nativeOrder())
    into = room(run.getInputTensor(0).numBytes()); outs = List(run.outputTensorCount) { room(run.getOutputTensor(it).numBytes()) }
  }
  @Synchronized override fun run(input: FloatArray): List<FloatArray> {
    into.rewind(); into.asFloatBuffer().put(input); outs.forEach { it.rewind() }
    run.runForMultipleInputsOutputs(arrayOf(into), HashMap<Int, Any>().also { m -> outs.forEachIndexed { i, b -> m[i] = b } })
    return outs.map { b -> b.rewind(); FloatArray(b.capacity() / 4).also { b.asFloatBuffer().get(it) } }
  }
  override fun close() = run.close()
}

object Nets { /** Diganti saat dites di laptop, karena pustaka modelnya hanya ada untuk Android. */ var open: (Context, String) -> Model = { c, name -> Lite(c, name) } }
/** Membuka beberapa model, memakainya, lalu menutupnya lagi supaya memorinya bebas. */
fun <T> Context.nets(vararg names: String, use: (List<Net>) -> T): T { val open = ArrayList<Model>(); try { for (n in names) open.add(Nets.open(this, n)); return use(open) } finally { open.forEach { it.close() } } }
